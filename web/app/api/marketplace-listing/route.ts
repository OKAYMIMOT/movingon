import { NextRequest, NextResponse } from "next/server";
import { cleanJsonText, generateStructuredJson } from "../../../lib/aiProvider";

export async function POST(req: NextRequest) {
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
2. "description": Write 2 to 3 short, casual, plain-text sentences like a real person quickly typing on their phone while clearing out an estate.
   - NO bullet points, NO lists, NO headers, NO emojis, NO exclamation marks, and NO AI-sounding templates.
   - Mention what it is, its honest condition/material, casually note it's part of an estate sale, and end with "${roundedPrice}$ firm, door pickup."
3. Keep it genuinely nonchalant, informative, and human — never structured or polished like an AI ad.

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
        `${itemName} in ${condition} condition.\n• Clean and ready for a new home\n• Price is firm (${roundedPrice}$). Local pickup.`,
      provider: providerUsed,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
