import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  "https://movingon-api.onrender.com";

function base64UrlToBuffer(input: string): Buffer {
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  return Buffer.from(padded, "base64");
}

/**
 * Cryptographically verify an HS256 JWT using `JWT_SECRET` and check expiration.
 * Never accepts unsigned or forged tokens.
 */
export function verifySignedHs256Jwt(token: string, secret: string): boolean {
  if (!secret || secret === "dev-secret-change-in-production") return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlToBuffer(headerB64).toString("utf8")) as {
      alg?: unknown;
    };
    if (header?.alg !== "HS256") return false;

    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(`${headerB64}.${payloadB64}`)
      .digest();
    const actualSig = base64UrlToBuffer(sigB64);
    if (expectedSig.length !== actualSig.length) return false;
    if (!crypto.timingSafeEqual(expectedSig, actualSig)) return false;

    const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString("utf8")) as {
      sub?: unknown;
      email?: unknown;
      user_id?: unknown;
      exp?: unknown;
    };
    if (!payload || typeof payload !== "object") return false;
    const hasIdentity = Boolean(payload.sub || payload.email || payload.user_id);
    if (!hasIdentity) return false;
    if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) {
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
 * If the Render backend is temporarily unreachable (5xx / network timeout),
 * falls back ONLY to cryptographic HS256 signature verification using `JWT_SECRET`.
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

  const jwtSecret = process.env.JWT_SECRET || "";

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
    // Render backend returned 5xx (e.g. cold start) — fall back ONLY to cryptographically verified JWT
    if (verifySignedHs256Jwt(token, jwtSecret)) {
      return null;
    }
    return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 });
  } catch {
    // Render backend unreachable or timed out — fall back ONLY to cryptographically verified JWT
    if (verifySignedHs256Jwt(token, jwtSecret)) {
      return null;
    }
    return NextResponse.json({ error: "Unable to verify session" }, { status: 401 });
  }
}
