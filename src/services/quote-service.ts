import type { QuoteRequestPayload, QuoteRequestType } from "@/types";
import { CrmQuoteService } from "./crm-quote-service";

export interface QuoteSubmissionResult {
  success: boolean;
  referenceNumber?: string;
  error?: string;
}

export interface QuoteSubmissionService {
  /** The same key means the same request: a repeated send must not create a second one. */
  submitQuote(data: QuoteRequestPayload, idempotencyKey: string): Promise<QuoteSubmissionResult>;
  wake?(): Promise<void>;
}

function generateReferenceNumber(): string {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const random = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `NE-WPC-${date}-${random}`;
}

function resolveRequestType(categories: Array<"doors" | "boards">): QuoteRequestType {
  const hasDoors = categories.includes("doors");
  const hasBoards = categories.includes("boards");
  if (hasDoors && hasBoards) return "both";
  if (hasBoards) return "boards";
  return "doors";
}

function buildEmailSubject(requestType: QuoteRequestType): string {
  if (requestType === "both") return "طلب عرض سعر جديد — أبواب وألواح WPC";
  if (requestType === "boards") return "طلب عرض سعر جديد — ألواح فوم WPC";
  return "طلب عرض سعر جديد — أبواب WPC";
}

export class MockQuoteService implements QuoteSubmissionService {
  async submitQuote(data: QuoteRequestPayload): Promise<QuoteSubmissionResult> {
    if (data.honeypot) {
      return { success: false, error: "Invalid submission" };
    }

    const referenceNumber = generateReferenceNumber();
    const requestType = data.requestType || resolveRequestType(data.selectedCategories);

    // Integration point for factory email / CRM — payload is structured for delivery.
    console.info("[MockQuoteService] Quote submission received", {
      subject: buildEmailSubject(requestType),
      referenceNumber,
      requestType,
      locale: data.locale,
      submittedAt: data.submittedAt,
      customer: {
        name: data.customer.fullName,
        phone: data.customer.primaryPhone,
        email: data.customer.email,
        city: data.customer.city,
        type: data.customer.customerType,
        preferredContact: data.customer.preferredContact,
      },
      doorProducts: data.selectedCategories.includes("doors") ? data.doors : [],
      boardProducts: data.selectedCategories.includes("boards") ? data.boards : [],
      attachments: data.attachments.map((file) => ({
        name: file.name,
        size: file.size,
        type: file.type,
      })),
    });

    return { success: true, referenceNumber };
  }
}

function createQuoteService(): QuoteSubmissionService {
  const url = process.env.CRM_LINK_URL?.trim();
  const secret = process.env.CRM_LINK_SECRET?.trim();
  if (!url && !secret) return new MockQuoteService();
  // Half a configuration must fail loudly instead of falling back to a made-up reference.
  if (!url || !secret) throw new Error("Set both CRM_LINK_URL and CRM_LINK_SECRET.");
  return new CrmQuoteService(new URL(url).origin, secret);
}

export const quoteService = createQuoteService();
