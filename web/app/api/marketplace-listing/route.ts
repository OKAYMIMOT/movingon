import { NextRequest, NextResponse } from "next/server";
import { consumeAiCredit } from "../../../lib/aiCredits";
import { cleanJsonText, generateStructuredJson } from "../../../lib/aiProvider";
import { checkRateLimit } from "../../../lib/rateLimit";
import { requireAuth } from "../../../lib/requireAuth";

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, { route: "marketplace-listing", limit: 40 });
  if (limited) return limited;
  const unauth = await requireAuth(req);
  if (unauth) return unauth;
  const creditBlocked = await consumeAiCredit(req, "marketplace_listing");
  if (creditBlocked) return creditBlocked;

  try {
    const {
      itemName,
      category = "Household Item",
      condition = "good",
      price = 0,
      imageBase64,
      verifiedBrand = null,
    } = (await req.json()) as {
      itemName?: string;
      category?: string;
      condition?: string;
      price?: number;
      imageBase64?: string;
      verifiedBrand?: string | null;
    };

    if (!itemName) {
      return NextResponse.json(
        { error: "itemName is required" },
        { status: 400 }
      );
    }

    const roundedPrice =
      price && price > 0 ? Math.max(5, Math.round(price / 5) * 5) : 0;

    const prompt = `You are a top-performing Facebook Marketplace / OfferUp / eBay listing writer.
Write a clean, scroll-stopping, honest resale listing for this item:
- Item: "${itemName}"
- Category: "${category}"
- Condition: "${condition}"
- Firm Price: ${roundedPrice}$
- Verified Brand: ${verifiedBrand ? `"${verifiedBrand}" (confirmed — include naturally in the listing)` : "None confirmed (keep completely general, NEVER guess a brand)"}

Rules:
1. "title": 3 to 7 words, natural search keywords buyers actually type (material, color if visible, item type). ${verifiedBrand ? `Include the verified brand "${verifiedBrand}" naturally.` : "NEVER guess or invent a brand name — keep it accurately generic."} No ALL CAPS, no emojis.
2. "description": Write 1 to 2 short, casual, plain-text sentences like a real person quickly typing on their phone.
   - NO bullet points, NO lists, NO headers, NO emojis, NO exclamation marks, and NO AI-sounding templates.
   - Mention what it is and its honest condition/material, and end with "${roundedPrice}$ firm, door pickup."
   - Do NOT mention an estate sale or where the item came from.
3. Keep it genuinely nonchalant, concise, and human — never structured or polished like an AI ad.

Return ONLY valid JSON (no markdown fences):
{
  "title": "...",
  "description": "..."
}`;

    const { rawText, providerUsed } = await generateStructuredJson({
      prompt,
      imageBase64:
        imageBase64 && imageBase64.startsWith("data:image/")
          ? imageBase64
          : undefined,
      temperature: 0.4,
    });

    const cleaned = cleanJsonText(rawText);
    const parsed = JSON.parse(cleaned) as {
      title?: string;
      description?: string;
    };

    return NextResponse.json({
      title: parsed.title || `${itemName} (${condition})`,
      description:
        parsed.description ||
        `${itemName} in ${condition} condition. ${roundedPrice}$ firm, door pickup.`,
      provider: providerUsed,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
