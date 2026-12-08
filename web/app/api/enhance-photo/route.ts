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

    const prompt = `Edit this exact photograph by ONLY removing the background behind the real "${itemName}" and placing the exact original photographed "${itemName}" on a clean contrasting studio backdrop.
NON-NEGOTIABLE HONESTY RULES:
1. ZERO RECREATION / PIXEL-FAITHFUL ONLY: Keep the EXACT photographed "${itemName}" 100% identical in design, shape, drawers/hardware, color, finish, wood grain, fabric, labels, and wear. NEVER invent, redraw, redesign, recolor, or substitute a similar-looking item.
2. REFUSE IF UNCLEAR: If the "${itemName}" in the photo is too blurry, heavily cut off, or cannot be cleanly isolated without inventing missing parts, DO NOT generate a fake replacement image — reply ONLY with the text "CANNOT_ISOLATE".
3. BACKGROUND & HAND REMOVAL: Remove only the surrounding room, floor, walls, clutter, cords, and any human hands/fingers.
4. CONTRASTING STUDIO BACKDROP: Place the exact real item on a clean solid studio backdrop:
   - Dark/brown/colored item -> bright warm off-white (#F4F3EF).
   - White/cream/silver/light item -> medium-dark slate charcoal (#3B4248).
   Add a subtle natural contact shadow beneath it.
5. NO CUT-OFFS: Keep 100% of the visible item uncropped with at least 12% clean studio margin on all 4 sides, no text, no watermarks, no borders.`;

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
      text?: string;
      inlineData?: { mimeType?: string; data?: string };
      inline_data?: { mime_type?: string; data?: string };
    }>;

    const textOut = parts.map((p) => p.text || "").join(" ").trim();
    if (textOut.includes("CANNOT_ISOLATE")) {
      return NextResponse.json({
        skipped: true,
        reason: "Photo unclear — kept original",
      });
    }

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
