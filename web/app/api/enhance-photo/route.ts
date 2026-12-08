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

    const mimeMatch = imageBase64.match(/^data:(image\/\w+);base64,/);
    const mimeType = mimeMatch?.[1] || "image/jpeg";
    const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");

    const prompt = `Separate the main subject ("${itemName}") cleanly from its original background and place it on a clean, contrasting studio backdrop for a high-converting Facebook Marketplace listing.
STRICT RULES:
1. SUBJECT INTEGRITY: Keep the EXACT "${itemName}" 100% unchanged and honest — preserve its exact shape, proportions, color, wood grain, fabric, labels, and any real wear or scratches so the buyer is never misled.
2. COMPLETE BACKGROUND & HAND REMOVAL: Completely remove 100% of the original room, floor, walls, clutter, cords, surrounding furniture, and ANY human hands, fingers, or arms touching or holding the item.
3. CONTRASTING STUDIO BACKGROUND COLOR: Replace the background with a clean, solid (or very subtle studio-lit) contrasting backdrop color that makes this specific item pop:
   - If the item is dark, black, brown, green, or richly colored -> use a crisp, bright warm off-white or soft light-gray backdrop (#F4F3EF).
   - If the item is white, cream, silver, or very light-colored -> use a clean medium-dark slate/warm charcoal backdrop (#3B4248) so the light edges stand out sharply.
4. LIGHTING & SHADOW: Add a soft, realistic grounded contact shadow directly beneath the item so it looks natural and three-dimensional, with balanced daylight exposure and sharp focus.
5. FRAMING (NO CUT-OFFS): NEVER crop, clip, or cut off ANY part of the "${itemName}" (keep all legs, corners, handles, lamp shades, and edges 100% intact). Zoom out slightly if needed so the ENTIRE item fits comfortably centered inside the 1:1 square frame with at least 12% clean studio margin on all 4 sides, no text, no watermarks, and no borders.`;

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

    return NextResponse.json({
      imageBase64: `data:${outMime};base64,${outData}`,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
