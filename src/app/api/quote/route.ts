import { NextResponse } from "next/server";
import { quoteWizardSchema } from "@/lib/validation/quote-wizard-schema";
import { quoteService } from "@/services/quote-service";
import type { QuoteRequestType } from "@/types";

/** Long enough for a sleeping trial CRM to wake up. */
export const maxDuration = 120;

const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{16,128}$/;

/** Called when the form opens, so a sleeping CRM is awake by the time it is submitted. */
export async function GET() {
  await quoteService.wake?.();
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

function resolveRequestType(categories: Array<"doors" | "boards">): QuoteRequestType {
  const hasDoors = categories.includes("doors");
  const hasBoards = categories.includes("boards");
  if (hasDoors && hasBoards) return "both";
  if (hasBoards) return "boards";
  return "doors";
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = quoteWizardSchema.safeParse(body);

    // The schema coerces, so check the real value: consent must be an explicit true.
    if (!parsed.success || body.privacyAccepted !== true) {
      return NextResponse.json({ success: false, error: "Validation failed" }, { status: 400 });
    }

    const payload = {
      ...parsed.data,
      doors: parsed.data.selectedCategories.includes("doors") ? parsed.data.doors : [],
      boards: parsed.data.selectedCategories.includes("boards") ? parsed.data.boards : [],
      requestType: resolveRequestType(parsed.data.selectedCategories),
      submittedAt: new Date().toISOString(),
    };

    const sentKey = request.headers.get("idempotency-key") ?? "";
    const result = await quoteService.submitQuote(
      payload,
      IDEMPOTENCY_KEY.test(sentKey) ? sentKey : crypto.randomUUID(),
    );

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error ?? "Submission failed" },
        { status: result.error === "unavailable" ? 503 : 400 },
      );
    }

    return NextResponse.json({
      success: true,
      referenceNumber: result.referenceNumber,
      requestType: payload.requestType,
    });
  } catch {
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
