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

    const prompt = `You are an estate-sale and moving-inventory AI assistant.
Analyze this camera frame and identify distinct, sellable or movable household items visible (furniture, electronics, appliances, decor, tools, etc.).
Do NOT include items already in this list: ${JSON.stringify(existingNames)}.
Return ONLY a valid JSON array (no markdown fences) of up to 3 newly spotted items. Each object must have:
- "name": string (concise, descriptive, e.g. "Mid-Century Walnut Credenza")
- "category": string (e.g. "Furniture", "Electronics", "Lighting", "Decor", "Appliances", "Tools")
- "condition": "new" | "like_new" | "good" | "fair" | "poor"
- "estimated_value": number (realistic resale USD estimate, integer)
- "confidence_score": number (between 0.5 and 0.99)
- "disposition": "sell" | "keep" | "remove"
- "box_2d": [ymin, xmin, ymax, xmax] (4 integers from 0 to 1000 bounding the item in the frame)
If no new clear items are visible, return [].`;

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
