import { NextRequest, NextResponse } from "next/server";
import { consumeAiCredit } from "../../../lib/aiCredits";
import { cleanJsonText } from "../../../lib/aiProvider";
import { hashCacheKey, TtlLruCache, validateImagePayload } from "../../../lib/imageGuard";
import { checkRateLimit } from "../../../lib/rateLimit";
import { requireAuth } from "../../../lib/requireAuth";

interface PriceCheckResult {
  estimated_value: number;
  price_range: string;
  note: string;
  is_collectible: boolean;
  verified_brand: string | null;
  refined_name: string;
}

const priceCheckCache = new TtlLruCache<PriceCheckResult>(500, 24 * 60 * 60 * 1000);

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, { route: "price-check", limit: 40 });
  if (limited) return limited;
  const unauth = await requireAuth(req);
  if (unauth) return unauth;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "GEMINI_API_KEY is not configured" },
      { status: 500 }
    );
  }

  try {
    const { imageBase64, itemName = "item", category = "General", condition = "good" } =
      (await req.json()) as {
        imageBase64?: string;
        itemName?: string;
        category?: string;
        condition?: string;
      };

    if (!imageBase64) {
      return NextResponse.json(
        { error: "imageBase64 is required" },
        { status: 400 }
      );
    }

    const tooLarge = validateImagePayload(imageBase64);
    if (tooLarge) return tooLarge;

    // Serve cached price check for identical item/category/condition without spending a credit or Gemini call
    const cacheKey = hashCacheKey(
      itemName.trim().toLowerCase(),
      category.trim().toLowerCase(),
      condition.trim().toLowerCase()
    );
    const cached = priceCheckCache.get(cacheKey);
    if (cached) {
      return NextResponse.json({ ...cached, cached: true });
    }

    const creditBlocked = await consumeAiCredit(req, "price_check");
    if (creditBlocked) return creditBlocked;

    const mimeMatch = imageBase64.match(/^data:(image\/\w+);base64,/);
    const mimeType = mimeMatch?.[1] || "image/jpeg";
    const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");

    const prompt = `You are an expert estate appraiser and resale market researcher.
Carefully inspect this photo of "${itemName}" (Category: ${category}, Condition: ${condition}).
1. Look closely for ANY text, artist signature, poster title, edition number, brand logo, model number, maker's mark, or collectible/vintage/designer details.
2. Use Google Search to check real current secondary-market sold prices (eBay Sold, Heritage Auctions, 1stDibs, Chairish, Reverb, Facebook Marketplace) for this EXACT brand, model, and "${condition}" condition (or closest authentic comparable).
3. Price accurately for the exact brand, model, AND observed "${condition}" condition — if it is a collectible, signed print, original movie/concert poster, antique, luxury item, or designer piece, reflect its TRUE average market value (even if $500, $2,000, or $5,000+), and never default to generic $20-$30 thrift prices.

Return ONLY valid JSON (no markdown fences):
{
  "estimated_value": integer_average_market_usd,
  "price_range": "e.g. $4,200 - $5,500",
  "note": "brief 1-sentence comp explanation (max 14 words)",
  "is_collectible": boolean,
  "verified_brand": "exact brand/maker name ONLY if 100% certain from legible logo, label, or unmistakable authentic match, otherwise null",
  "refined_name": "more accurate Marketplace title if brand/artist/model is identified, else same name"
}`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: mimeType,
                    data: base64Data,
                  },
                },
              ],
            },
          ],
          tools: [{ google_search: {} }],
          generationConfig: {
            temperature: 0.15,
          },
        }),
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      return NextResponse.json(
        { error: `Price check failed (${response.status})`, details: errText },
        { status: 502 }
      );
    }

    const data = await response.json();
    const parts = (data?.candidates?.[0]?.content?.parts ?? []) as Array<{
      text?: string;
    }>;
    const rawText = parts.map((p) => p.text || "").join("\n").trim();

    let parsed: {
      estimated_value?: number;
      price_range?: string;
      note?: string;
      is_collectible?: boolean;
      verified_brand?: string | null;
      refined_name?: string;
    } = {};
    try {
      const cleaned = cleanJsonText(rawText);
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      const jsonSlice =
        start !== -1 && end !== -1 ? cleaned.slice(start, end + 1) : cleaned;
      parsed = JSON.parse(jsonSlice);
    } catch {
      return NextResponse.json(
        { error: "Could not parse appraisal response", rawText },
        { status: 502 }
      );
    }

    const result: PriceCheckResult = {
      estimated_value: Math.max(0, Math.round(Number(parsed.estimated_value) || 0)),
      price_range: parsed.price_range || "",
      note: parsed.note || "",
      is_collectible: Boolean(parsed.is_collectible),
      verified_brand:
        typeof parsed.verified_brand === "string" && parsed.verified_brand.trim()
          ? parsed.verified_brand.trim()
          : null,
      refined_name: parsed.refined_name || itemName,
    };
    priceCheckCache.set(cacheKey, result);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
