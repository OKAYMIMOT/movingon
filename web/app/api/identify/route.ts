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

    const prompt = `Identify up to 4 household/estate items that the camera is clearly held on and framing cleanly (both large items like furniture/TVs/appliances AND small/medium items like electronics, tools, lamps, kitchenware, decor, bags, collectibles when framed cleanly).
STRICT FRAMING RULES:
- ONLY return items that are 100% FULLY IN VIEW, unobstructed, and clearly framed — good enough to be a clean standalone Marketplace listing photo.
- STRICTLY SKIP any item that is cut off by the edge of the image, only partially visible, heavily blocked, or in the distant background.
- Ignore walls, floors, ceilings, windows, trash, or blurry shapes.
- Never guess a brand unless text/logo is clearly legible; otherwise use a clean generic name.
- Already-detected: ${JSON.stringify(existingNames)}. Prioritize new cleanly-framed items; only repeat an existing exact "name" if it is framed even more cleanly/centered now.
Return ONLY a JSON array of objects:
[{"name":"string","category":"Furniture|Electronics|Lighting|Decor|Appliances|Tools|General","condition":"new|like_new|good|fair|poor","estimated_value":integer_fast_sell_usd,"confidence_score":0.65_to_0.99,"disposition":"sell|keep|remove","box_2d":[ymin,xmin,ymax,xmax]}]
If no item is cleanly and completely framed, return [].`;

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
