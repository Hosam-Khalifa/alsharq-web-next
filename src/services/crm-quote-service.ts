import { createHash, createHmac, randomBytes } from "node:crypto";
import type { QuoteRequestPayload } from "@/types";
import type { QuoteSubmissionResult, QuoteSubmissionService } from "./quote-service";

/** Path covered by the signature. It names the CRM operation, not the address we post to. */
const SIGNED_PATH = "/integrations/v1/website/quotation-requests";
const SUBMIT_PATH = "/api/integrations/quotation-requests";
const WAKE_PATH = "/api/backend/health/ready";
const ATTEMPT_TIMEOUT_MS = 65_000;
/** The free trial server sleeps when idle and needs about a minute to wake up. */
const TOTAL_BUDGET_MS = 110_000;
const RETRY_DELAY_MS = 3_000;

function optional(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

/** Only the fields the CRM contract knows. Files, consent and anti-bot fields stay here. */
function toEnvelope(data: QuoteRequestPayload) {
  const { customer } = data;
  return {
    schemaVersion: 1,
    locale: data.locale ?? "ar",
    customer: {
      fullName: customer.fullName,
      primaryPhone: customer.primaryPhone,
      secondaryPhone: optional(customer.secondaryPhone),
      email: customer.email,
      city: customer.city,
      customerType: customer.customerType,
      companyName:
        customer.customerType === "individual" ? undefined : optional(customer.companyName),
      projectType: customer.projectType,
      expectedDate: optional(customer.expectedDate),
      preferredContact: customer.preferredContact,
      projectNotes: optional(customer.projectNotes),
    },
    selectedCategories: data.selectedCategories,
    doors: data.doors.map((door) => ({
      productCode: door.productCode,
      quantity: Number(door.quantity),
      measurementType: door.measurementType,
      ...(door.measurementType === "standard"
        ? { standardWidth: door.standardWidth }
        : { customWidthCm: Number(door.customWidthCm) }),
      heightCm: Number(door.heightCm),
      frameSize: door.frameSize,
      finish: door.finish,
      includeFrame: door.includeFrame,
      accessories: door.accessories,
      notes: optional(door.notes),
    })),
    boards: data.boards.map((board) => ({
      thicknessMm: board.thicknessMm,
      sizeMm: board.sizeMm,
      density: board.density,
      classification: board.classification,
      quantityType: board.quantityType,
      quantity: Number(board.quantity),
      application: board.application,
      fabricationService: board.fabricationService,
      fabricationNotes: optional(board.fabricationNotes),
      notes: optional(board.notes),
    })),
    attachments: [],
  };
}

/** Sends quote requests to the CRM, server to server. The secret never reaches the browser. */
export class CrmQuoteService implements QuoteSubmissionService {
  private readonly key: Buffer;

  constructor(
    private readonly baseUrl: string,
    secret: string,
  ) {
    if (secret.length < 32) throw new Error("CRM_LINK_SECRET is too short.");
    this.key = createHash("sha256").update(secret, "utf8").digest();
  }

  /** Wakes a sleeping trial server while the visitor is still filling in the form. */
  async wake(): Promise<void> {
    try {
      await fetch(`${this.baseUrl}${WAKE_PATH}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
      });
    } catch {
      // Submitting retries anyway.
    }
  }

  async submitQuote(
    data: QuoteRequestPayload,
    idempotencyKey: string,
  ): Promise<QuoteSubmissionResult> {
    if (data.honeypot) return { success: false, error: "rejected" };

    const body = JSON.stringify(toEnvelope(data));
    const deadline = Date.now() + TOTAL_BUDGET_MS;

    // The same key on every attempt: the CRM returns the first reference instead of a duplicate.
    for (;;) {
      const status = await this.attempt(body, idempotencyKey, deadline - Date.now());
      if (typeof status === "string") return { success: true, referenceNumber: status };
      if (status === 400 || status === 409 || status === 413) {
        return { success: false, error: "rejected" };
      }
      const retryable = status === 0 || status >= 500;
      if (!retryable || Date.now() + RETRY_DELAY_MS * 2 > deadline) {
        // Status only. Never log customer data or the secret.
        console.error(`[CrmQuoteService] Request not delivered, last status ${status}`);
        return { success: false, error: "unavailable" };
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }

  /** The CRM reference, or the HTTP status when it was not confirmed (0 for no answer). */
  private async attempt(
    body: string,
    idempotencyKey: string,
    remainingMs: number,
  ): Promise<string | number> {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const nonce = randomBytes(16).toString("hex");
    const signature = createHmac("sha256", this.key)
      .update(["v1", "POST", SIGNED_PATH, timestamp, nonce, idempotencyKey, ""].join("\n"))
      .update(body)
      .digest("hex");
    try {
      const response = await fetch(`${this.baseUrl}${SUBMIT_PATH}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": idempotencyKey,
          "x-alsharq-timestamp": timestamp,
          "x-alsharq-nonce": nonce,
          "x-alsharq-signature": `v1=${signature}`,
        },
        body,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(Math.min(ATTEMPT_TIMEOUT_MS, remainingMs)),
      });
      if (response.status !== 200 && response.status !== 201) return response.status;
      const { reference } = (await response.json()) as { reference?: unknown };
      return typeof reference === "string" && /^ASH-\d{4}-[A-Z0-9]+$/.test(reference)
        ? reference
        : 502;
    } catch {
      return 0;
    }
  }
}
