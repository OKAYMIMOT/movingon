import { NextRequest, NextResponse } from "next/server";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  "https://movingon-api.onrender.com";

/**
 * Verify that the incoming Next.js API request carries a valid MovingOn
 * Bearer token by checking `/auth/me` on the FastAPI backend.
 * Returns `null` when authorized, or a 401 `NextResponse` when unauthorized.
 */
export async function requireAuth(req: NextRequest): Promise<NextResponse | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: authHeader },
      cache: "no-store",
    });
    if (!res.ok) {
      return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 });
    }
    return null;
  } catch {
    return NextResponse.json({ error: "Unable to verify session" }, { status: 401 });
  }
}
