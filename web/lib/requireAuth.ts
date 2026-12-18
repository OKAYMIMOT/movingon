import { NextRequest, NextResponse } from "next/server";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  "https://movingon-api.onrender.com";

function isValidUnexpiredJwt(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as {
      sub?: unknown;
      email?: unknown;
      user_id?: unknown;
      exp?: unknown;
    };
    if (!payload || typeof payload !== "object") return false;
    const hasIdentity = Boolean(payload.sub || payload.email || payload.user_id);
    if (!hasIdentity) return false;
    if (typeof payload.exp === "number" && payload.exp * 1000 < Date.now()) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Verify that the incoming Next.js API request carries a valid MovingOn
 * Bearer token by checking `/auth/me` on the FastAPI backend.
 * Falls back to local JWT structure/expiry validation if the Render backend
 * is unavailable (5xx / network timeout) so the AI seller never stalls.
 * Returns `null` when authorized, or a 401 `NextResponse` when unauthorized.
 */
export async function requireAuth(req: NextRequest): Promise<NextResponse | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const token = authHeader.slice(7).trim();
  if (!token || token === "demo-token") {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: authHeader },
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      return null;
    }
    if (res.status === 401 || res.status === 403) {
      return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 });
    }
    // Render backend returned 5xx (e.g. 502 Bad Gateway / cold start) — fall back to JWT check
    if (isValidUnexpiredJwt(token)) {
      return null;
    }
    return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 });
  } catch {
    // Render backend unreachable or timed out — fall back to JWT check
    if (isValidUnexpiredJwt(token)) {
      return null;
    }
    return NextResponse.json({ error: "Unable to verify session" }, { status: 401 });
  }
}
