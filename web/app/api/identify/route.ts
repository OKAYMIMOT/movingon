import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "GEMINI_API_KEY is not configured" },
      { status: 500 }
    );
  }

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

    const prompt = `You are an estate-sale and moving-inventory AI assistant for Facebook Marketplace / Craigslist / OfferUp.
Analyze this camera frame and identify ONLY clear, prominent, high-value sellable or movable items that are well-framed and mostly in view (e.g., furniture, TVs, appliances, bicycles, instruments, larger lamps/decor, or a single smaller item ONLY if the user is framing it clearly up close as the main subject).

STRICT FILTERING RULES:
- IGNORE small background clutter, knick-knacks, cups, mugs, bottles, remotes, cables, loose papers, books, pillows, or tiny objects in the background.
- IGNORE blurry, heavily obscured, or mostly cut-off items.
- BRANDS: NEVER guess, assume, or invent a brand name (e.g., IKEA, Sony, West Elm, Samsung) unless the brand logo or text is unmistakably, clearly legible in the photo. It is much better to use a clean, accurate generic description (e.g., "Wood Dining Table", "Black Office Chair", "Floor Lamp") than to guess a wrong brand.
- Only return items that occupy a clear, substantial portion of the frame (at least ~15% of the frame width/height) and would make a good standalone Marketplace listing photo.
- Already-detected items list: ${JSON.stringify(existingNames)}.
  - If an item in the frame is one of the already-detected items AND is very clearly, cleanly framed right now, you MAY return it using the EXACT same "name" from the list so we can upgrade its photo.
  - Otherwise, prioritize newly spotted prominent items.

Return ONLY a valid JSON array (no markdown fences) of up to 2 prominent items currently well-framed in view. Each object must have:
- "name": string (concise, descriptive, e.g. "Mid-Century Walnut Credenza")
- "category": string (e.g. "Furniture", "Electronics", "Lighting", "Decor", "Appliances", "Tools")
- "condition": "new" | "like_new" | "good" | "fair" | "poor"
- "estimated_value": number (realistic FAST-SELL local pickup USD price on Facebook Marketplace/Craigslist to sell within 3-7 days — typically 65-80% of average used asking price, never retail price, integer)
- "confidence_score": number (between 0.65 and 0.99)
- "disposition": "sell" | "keep" | "remove"
- "box_2d": [ymin, xmin, ymax, xmax] (4 integers from 0 to 1000 tightly bounding the full item)
If no clear, prominent new items are visible, return [].`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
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
                    mime_type: "image/jpeg",
                    data: base64Data,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
          },
        }),
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      return NextResponse.json(
        { error: `Gemini API error: ${response.status}`, details: errText },
        { status: 502 }
      );
    }

    const data = await response.json();
    const rawText: string =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "[]";

    let parsed: unknown[] = [];
    try {
      const cleaned = rawText.replace(/```json|```/g, "").trim();
      const maybeArray = JSON.parse(cleaned);
      if (Array.isArray(maybeArray)) {
        parsed = maybeArray;
      }
    } catch {
      parsed = [];
    }

    return NextResponse.json({ items: parsed });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
