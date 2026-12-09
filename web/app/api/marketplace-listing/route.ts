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
1. "title": 4 to 9 words, natural search keywords buyers actually type (material, style, color if visible in photo, item type). ${verifiedBrand ? `Include the verified brand "${verifiedBrand}" naturally.` : "NEVER guess or invent a brand name — keep it accurately generic."} No ALL CAPS, no spammy emojis.
2. "description": 3 to 4 short, calm, nonchalant lines:
   - 1 relaxed, matter-of-fact opening sentence stating what it is, its honest condition, and casually mentioning it is part of an estate sale (no hype, no exclamation marks, no salesy fluff).
   - 2 short bullet points ("• ...") covering practical details visible in the photo (material, color/finish, everyday use).
   - Final line: "Part of an estate sale. Price is firm (${roundedPrice}$). Local pickup."
3. Keep the tone genuinely calm, nonchalant, and informative — like a normal person casually clearing out a home. Never sound like an ad or a bot.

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
