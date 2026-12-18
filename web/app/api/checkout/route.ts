import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "../../../lib/requireAuth";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  "https://movingon-api.onrender.com";

export async function POST(req: NextRequest) {
  const unauth = await requireAuth(req);
  if (unauth) return unauth;

  const authHeader = req.headers.get("authorization")!;
  try {
    const body = (await req.json().catch(() => ({}))) as {
      tier?: string;
      property_id?: number;
      success_url?: string;
      cancel_url?: string;
    };
    const res = await fetch(`${API_BASE}/billing/pass-checkout`, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        tier: body.tier || "estate_pass",
        ...(body.property_id ? { property_id: body.property_id } : {}),
        ...(body.success_url ? { success_url: body.success_url } : {}),
        ...(body.cancel_url ? { cancel_url: body.cancel_url } : {}),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to start checkout" },
      { status: 502 }
    );
  }
}
