import { NextRequest, NextResponse } from "next/server";
import { consumeAiCredit } from "../../../lib/aiCredits";
import { hashCacheKey, TtlLruCache, validateImagePayload } from "../../../lib/imageGuard";
import { checkRateLimit } from "../../../lib/rateLimit";
import { requireAuth } from "../../../lib/requireAuth";

const enhancePhotoCache = new TtlLruCache<string>(100, 2 * 60 * 60 * 1000);

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, { route: "enhance-photo", limit: 40 });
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
    const { imageBase64, itemName = "household item" } = (await req.json()) as {
      imageBase64?: string;
      itemName?: string;
    };

    if (!imageBase64) {
      return NextResponse.json(
        { error: "imageBase64 is required" },
        { status: 400 }
      );
    }

    const tooLarge = validateImagePayload(imageBase64);
    if (tooLarge) return tooLarge;

    const cacheKey = hashCacheKey(itemName.trim().toLowerCase(), imageBase64);
    const cachedImage = enhancePhotoCache.get(cacheKey);
    if (cachedImage) {
      return NextResponse.json({ imageBase64: cachedImage, cached: true });
    }

    const creditBlocked = await consumeAiCredit(req, "enhance_photo");
    if (creditBlocked) return creditBlocked;

    const mimeMatch = imageBase64.match(/^data:(image\/\w+);base64,/);
    const mimeType = mimeMatch?.[1] || "image/jpeg";
    const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");

    const prompt = `Separate the real photographed "${itemName}" cleanly from its original background and place it centered on a clean contrasting studio backdrop for a Facebook Marketplace listing.
RULES:
1. STAY TRUE TO THE REAL ITEM: Keep the actual photographed "${itemName}" 100% accurate to its real design, shape, color, material, and details. You may cleanly adjust lighting, exposure, and placement on the studio backdrop, but NEVER invent or substitute a different product.
2. STRICT BRAND & LOGO HONESTY (CRITICAL): NEVER invent, guess, hallucinate, add, or alter any brand name, logo, badge, wordmark, or text on the item. Only preserve a brand logo or text if it is unmistakably clear and legible in the original photo. If a logo/label is blurry, partially visible, or absent, keep that area completely clean and unbranded — it is ALWAYS better to show NO brand than to show a wrong or misspelled brand.
3. COMPLETE BACKGROUND & HAND REMOVAL: Always remove 100% of the original room, floor, walls, clutter, cords, surrounding furniture, and any human hands or fingers.
4. CONTRASTING STUDIO BACKDROP:
   - Dark/brown/colored item -> bright warm off-white (#F4F3EF).
   - White/cream/silver/light item -> medium-dark slate charcoal (#3B4248).
   Add a soft, natural grounded contact shadow beneath it.
5. NO CUT-OFFS: Keep 100% of the item uncropped with at least 12% clean studio margin on all 4 sides, no added text, no watermarks, no borders.`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent?key=${apiKey}`,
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
          generationConfig: {
            responseModalities: ["IMAGE", "TEXT"],
          },
        }),
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      return NextResponse.json(
        { error: `Gemini Image API error: ${response.status}`, details: errText },
        { status: 502 }
      );
    }

    const data = await response.json();
    const parts = (data?.candidates?.[0]?.content?.parts ?? []) as Array<{
      text?: string;
      inlineData?: { mimeType?: string; data?: string };
      inline_data?: { mime_type?: string; data?: string };
    }>;

    const imgPart = parts.find((p) => p.inlineData?.data || p.inline_data?.data);
    const outData = imgPart?.inlineData?.data || imgPart?.inline_data?.data;
    const outMime =
      imgPart?.inlineData?.mimeType ||
      imgPart?.inline_data?.mime_type ||
      "image/png";

    if (!outData) {
      return NextResponse.json(
        { error: "No enhanced image returned by model" },
        { status: 502 }
      );
    }

    const enhancedDataUrl = `data:${outMime};base64,${outData}`;
    enhancePhotoCache.set(cacheKey, enhancedDataUrl);
    return NextResponse.json({
      imageBase64: enhancedDataUrl,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
