import { NextRequest, NextResponse } from "next/server";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  "https://movingon-api.onrender.com";

export type AiCreditAction =
  | "identify"
  | "enhance_photo"
  | "price_check"
  | "marketplace_listing"
  | "marketplace_reply";

/**
 * Consume 1 persistent AI credit on the FastAPI backend before invoking Gemini.
 * Returns `null` when allowed, or a 402/401/429 `NextResponse` when blocked.
 */
export async function consumeAiCredit(
  req: NextRequest,
  action: AiCreditAction
): Promise<NextResponse | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const res = await fetch(`${API_BASE}/ai/consume-credit`, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action }),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });

    if (res.ok) {
      return null;
    }

    if (res.status === 402) {
      let detail: Record<string, unknown> = {};
      try {
        const body = (await res.json()) as { detail?: Record<string, unknown> | string };
        if (body?.detail && typeof body.detail === "object") {
          detail = body.detail;
        } else if (typeof body?.detail === "string") {
          detail = { message: body.detail };
        }
      } catch {
        // ignore parse error
      }
      return NextResponse.json(
        {
          error:
            (detail.message as string) ||
            "MovingOn's free AI budget has been reached. Purchase an Estate Pass via Stripe to continue.",
          code: (detail.code as string) || "CREDIT_LIMIT_REACHED",
          upgradeRequired: true,
          checkoutEndpoint: "/api/checkout",
          estatePassPriceCents:
            typeof detail.estate_pass_price_cents === "number"
              ? detail.estate_pass_price_cents
              : 2900,
          action,
        },
        { status: 402 }
      );
    }

    if (res.status === 429) {
      let msg = "Daily free-tier AI limit reached. Upgrade to an Estate Pass or try again tomorrow.";
      try {
        const body = (await res.json()) as { detail?: string | { message?: string } };
        if (typeof body?.detail === "string") msg = body.detail;
        else if (body?.detail?.message) msg = body.detail.message;
      } catch {
        // ignore
      }
      return NextResponse.json(
        { error: msg, code: "DAILY_CAP_REACHED", upgradeRequired: true },
        { status: 429 }
      );
    }

    if (res.status === 401 || res.status === 403) {
      return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 });
    }

    // Render 5xx cold-start fallback: requireAuth already verified the signed JWT
    return null;
  } catch {
    // Render timeout fallback: requireAuth already verified the signed JWT
    return null;
  }
}
