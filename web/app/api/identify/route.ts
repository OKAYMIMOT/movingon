import { NextRequest, NextResponse } from "next/server";
import { cleanJsonText, generateStructuredJson } from "../../../lib/aiProvider";
import { checkRateLimit } from "../../../lib/rateLimit";

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, { route: "identify", limit: 60 });
  if (limited) return limited;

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

    const prompt = `Identify up to 6 clear, recognizable household/estate items visible in this frame — include ALL sizes: large (furniture, TVs, appliances), medium (chairs, lamps, microwaves, coffee makers, speakers, decor), AND small items (tools, electronics, headphones, watches, kitchen gadgets, collectibles, bags, shoes) especially when the camera is pointed at them.
Rules:
- ALWAYS identify movable, standalone small, medium, or large items that are CLEARLY visible in the photo — NEVER invent or hallucinate an item that is not unmistakably present.
- STRICTLY IGNORE all built-in house fixtures and architectural surfaces: kitchen/bathroom cabinets, built-in drawers, countertops, floors, hardwood/tile, ceilings, ceiling fans, recessed/ceiling lights, doors, windows, window blinds, sinks, faucets, toilets, tubs, walls, baseboards, vents, outlets, switches, stairs, trash, or blurry blobs.
- PRICING: Estimate the realistic AVERAGE secondary-market resale value in USD (eBay Sold / Facebook Marketplace / 1stDibs / Heritage Auctions). Pay close attention to collectibles, framed art/posters, vintage cameras, designer furniture, and high-end electronics — NEVER underprice rare or collectible pieces as generic $20-$30 decor.
- BRAND & PRODUCT INTELLIGENCE (CRITICAL): Carefully analyze the item's distinctive silhouette, industrial design, materials, colorway, hardware, and any visible logos or markings to identify the exact product and brand when genuinely recognizable (e.g., "KitchenAid Artisan Stand Mixer", "Herman Miller Aeron Chair", "Sonos One Smart Speaker", "Dyson V8 Cordless Vacuum"). However, NEVER guess or fabricate a brand if you are not genuinely confident — when unsure, omit the brand and describe the exact item accurately.
- TITLES: Write a crisp, accurate, buyer-friendly Marketplace title (2-6 words, Title Case) combining verified brand (only when certain) + visible color/material + exact item type (e.g. "Walnut Wood Coffee Table", "Stainless Steel Air Fryer", "Black Mesh Office Chair", "Brass Tripod Floor Lamp"). Never use vague labels like "Decor" or "Item".
- DEDUPLICATION (CRITICAL): Already-detected items: ${JSON.stringify(existingNames)}. Carefully compare shape, color, material, and function against this list. If an item in view is the SAME physical object as one already listed (even from a different angle, distance, or lighting), you MUST reuse its EXACT "name" from the list so we upgrade its photo instead of creating a duplicate. Do NOT merge genuinely different objects.
- QUANTITY / STACKING (CRITICAL): If several IDENTICAL or matching units are visible together (e.g. 4 matching dining chairs, 6 identical barstools, a set of 8 plates), return ONE entry for the whole group with "quantity" set to the count, a single box_2d around one representative unit (or the group), and a singular name WITHOUT the count in it (e.g. "Black Mesh Office Chair"). Never return the same matching item as several separate entries. estimated_value is the price of ONE unit. quantity defaults to 1.
Return ONLY a JSON array of objects:
[{"name":"string","category":"Furniture|Electronics|Lighting|Decor|Appliances|Tools|General","condition":"new|like_new|good|fair|poor","estimated_value":integer_fast_sell_usd,"quantity":integer_1_to_12,"confidence_score":0.65_to_0.99,"disposition":"sell|keep|remove","box_2d":[ymin,xmin,ymax,xmax]}]
If none, return [].`;

    const { rawText, providerUsed } = await generateStructuredJson({
      prompt,
      imageBase64: base64Data,
      temperature: 0.2,
      maxOutputTokens: 900,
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
