import crypto from "crypto";
import { NextResponse } from "next/server";

const MAX_IMAGE_BASE64_CHARS = 8_000_000; // ~6 MB decoded

export function validateImagePayload(imageBase64: string): NextResponse | null {
  if (imageBase64.length > MAX_IMAGE_BASE64_CHARS) {
    return NextResponse.json(
      { error: "Image is too large. Please upload an image under 6 MB." },
      { status: 413 }
    );
  }
  return null;
}

export function hashCacheKey(...parts: string[]): string {
  const h = crypto.createHash("sha256");
  for (const part of parts) {
    h.update(part);
    h.update("\0");
  }
  return h.digest("hex");
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TtlLruCache<T> {
  private map = new Map<string, CacheEntry<T>>();
  constructor(
    private maxEntries: number,
    private ttlMs: number
  ) {}

  get(key: string): T | null {
    const entry = this.map.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return null;
    }
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) this.map.delete(oldestKey);
    }
    this.map.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }
}
