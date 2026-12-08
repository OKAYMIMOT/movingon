import { NextRequest, NextResponse } from "next/server";
import { cleanJsonText, generateStructuredJson } from "../../../lib/aiProvider";

export async function POST(req: NextRequest) {
  try {
    const { imageBase64, existingNames = [] } = (await req.json()) as {
      imageBase64?: string;
      existingNames?: string[];
    };

    if (!imageBase64) {
      return NextResponse.json(
        { error: "imageBase64 is required" },
        { status: 400 }
      );
    }

    const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");

    const prompt = `You are a fast, smart estate-sale and moving-inventory AI assistant for Facebook Marketplace / Craigslist / OfferUp.
Analyze this camera frame and identify ALL clear, recognizable items in view — BOTH large items (furniture, TVs, appliances, bicycles, instruments, rugs) AND smaller/medium items (electronics, headphones, speakers, kitchen gadgets, tools, lamps, decor, collectibles, shoes, bags, sports gear, cameras, etc.).

FILTERING RULES:
- DO capture small and medium items whenever they are recognizable and clearly visible — do not skip them just because they are small.
- ONLY ignore walls, floors, ceilings, windows, literal trash, or completely blurry unidentifiable shapes.
- BRANDS: NEVER guess, assume, or invent a brand name unless the brand logo or text is clearly legible in the photo. Use a clean, accurate generic description (e.g., "Wood Dining Table", "Wireless Headphones", "Desk Lamp") if the brand isn't readable.
- Already-detected items list: ${JSON.stringify(existingNames)}.
  - If an item in the frame is one of the already-detected items AND is very clearly, cleanly framed right now, you MAY return it using the EXACT same "name" from the list so we can upgrade its photo.
  - Otherwise, prioritize newly spotted items of any size.

Return ONLY a valid JSON array (no markdown fences) of up to 6 items currently visible in view. Each object must have:
- "name": string (concise, descriptive, e.g. "Mid-Century Walnut Credenza")
- "category": string (e.g. "Furniture", "Electronics", "Lighting", "Decor", "Appliances", "Tools")
- "condition": "new" | "like_new" | "good" | "fair" | "poor"
- "estimated_value": number (realistic FAST-SELL local pickup USD price on Facebook Marketplace/Craigslist to sell within 3-7 days — typically 65-80% of average used asking price, never retail price, integer)
- "confidence_score": number (between 0.65 and 0.99)
- "disposition": "sell" | "keep" | "remove"
- "box_2d": [ymin, xmin, ymax, xmax] (4 integers from 0 to 1000 tightly bounding the full item)
If no clear, prominent new items are visible, return [].`;

    const { rawText, providerUsed } = await generateStructuredJson({
      prompt,
      imageBase64: base64Data,
      temperature: 0.2,
    });

    let parsed: unknown[] = [];
    try {
      const cleaned = cleanJsonText(rawText);
      const maybeArray = JSON.parse(cleaned);
      if (Array.isArray(maybeArray)) {
        parsed = maybeArray;
      } else if (
        maybeArray &&
        typeof maybeArray === "object" &&
        Array.isArray((maybeArray as { items?: unknown[] }).items)
      ) {
        parsed = (maybeArray as { items: unknown[] }).items;
      }
    } catch {
      parsed = [];
    }

    return NextResponse.json({ items: parsed, provider: providerUsed });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
