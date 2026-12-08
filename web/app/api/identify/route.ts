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

    const prompt = `Identify up to 4 clear, recognizable household/estate items that the camera is focused on (both large items like furniture/TVs/appliances AND small/medium items like electronics, tools, lamps, kitchenware, decor, bags, collectibles).
Rules:
- Focus on the main item(s) clearly visible in view that would make a good Marketplace listing photo.
- Skip barely-visible cut-off edges, distant background clutter, walls, floors, ceilings, windows, trash, or blurry blobs.
- Never guess a brand unless text/logo is clearly legible; otherwise use a clean, simple canonical name (e.g. "Floor Lamp", "Office Chair", "Coffee Table").
- DEDUPLICATION (CRITICAL): Already-detected items: ${JSON.stringify(existingNames)}. If an item in view is the SAME physical object as an already-detected item (even from a new angle), you MUST reuse its EXACT "name" from the list — NEVER invent a slightly different name for the same item.
Return ONLY a JSON array of objects:
[{"name":"string","category":"Furniture|Electronics|Lighting|Decor|Appliances|Tools|General","condition":"new|like_new|good|fair|poor","estimated_value":integer_fast_sell_usd,"confidence_score":0.65_to_0.99,"disposition":"sell|keep|remove","box_2d":[ymin,xmin,ymax,xmax]}]
If none, return [].`;

    const { rawText, providerUsed } = await generateStructuredJson({
      prompt,
      imageBase64: base64Data,
      temperature: 0.2,
      maxOutputTokens: 450,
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
