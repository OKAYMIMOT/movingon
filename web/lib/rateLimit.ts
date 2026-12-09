import { NextRequest, NextResponse } from "next/server";

interface RateLimitConfig {
  /** Route identifier used to namespace the rate-limit bucket. */
  route: string;
  /** Maximum number of requests allowed within `windowMs`. */
  limit: number;
  /** Sliding window duration in milliseconds (default: 60_000). */
  windowMs?: number;
}

const buckets = new Map<string, number[]>();
const MAX_BUCKETS = 5_000;

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Lightweight in-memory sliding-window rate limiter for Next.js API routes.
 * Returns a 429 NextResponse if the caller exceeds `limit` within `windowMs`,
 * or `null` if the request is allowed.
 */
export function checkRateLimit(
  req: NextRequest,
  { route, limit, windowMs = 60_000 }: RateLimitConfig
): NextResponse | null {
  const now = Date.now();
  const windowStart = now - windowMs;
  const key = `${route}:${getClientIp(req)}`;

  // Evict stale buckets if the map grows too large
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, timestamps] of buckets) {
      if (timestamps.length === 0 || timestamps[timestamps.length - 1] < windowStart) {
        buckets.delete(k);
      }
    }
  }

  const timestamps = (buckets.get(key) ?? []).filter((ts) => ts > windowStart);

  if (timestamps.length >= limit) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, timestamps);
    return NextResponse.json(
      { error: "Too many requests. Please slow down and try again shortly." },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfterSeconds),
          "X-RateLimit-Limit": String(limit),
          "X-RateLimit-Remaining": "0",
        },
      }
    );
  }

  timestamps.push(now);
  buckets.set(key, timestamps);
  return null;
}
