import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "../../../lib/rateLimit";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  "https://movingon-api.onrender.com";

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  try {
    const res = await fetch(`${API_BASE}/harbor-light`, {
      headers: { Authorization: authHeader },
      cache: "no-store",
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch Harbor Light queue" },
      { status: 502 }
    );
  }
}

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, { route: "harbor-light", limit: 20 });
  if (limited) return limited;
  const authHeader = req.headers.get("authorization");
  if (!authHeader) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  try {
    const body = await req.json();
    const res = await fetch(`${API_BASE}/harbor-light`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: authHeader },
      body: JSON.stringify(body),
    });
    const data = await res.json();

    if (res.ok) {
      const resendKey = process.env.RESEND_API_KEY;
      const harborEmail = process.env.HARBOR_LIGHT_EMAIL || process.env.NOTIFY_EMAIL_TO;
      const record = data.request;
      if (resendKey && harborEmail && record) {
        const itemLines = (record.items || [])
          .map(
            (i: { name: string; category: string; condition: string; estimatedValue: number }) =>
              `- ${i.name} (${i.category}, ${i.condition}) — Est. $${i.estimatedValue}`
          )
          .join("\n");
        await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: process.env.NOTIFY_EMAIL_FROM || "MovingOn <notifications@resend.dev>",
            to: [harborEmail],
            subject: `Harbor Light Donation Pickup: ${(record.items || []).length} items ($${record.totalEstimatedValue})`,
            text: `New donation pickup request from ${record.sellerName} (${record.propertyAddress}).\n\nItems:\n${itemLines}\n\nTotal Estimated Value: $${record.totalEstimatedValue}`,
          }),
        }).catch(() => {});
      }
    }

    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create donation request" },
      { status: 502 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  try {
    const body = await req.json();
    const res = await fetch(`${API_BASE}/harbor-light`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: authHeader },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update donation request" },
      { status: 502 }
    );
  }
}
