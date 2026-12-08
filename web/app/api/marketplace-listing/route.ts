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
    const {
      itemName,
      category = "Household Item",
      condition = "good",
      price = 0,
      imageBase64,
    } = (await req.json()) as {
      itemName?: string;
      category?: string;
      condition?: string;
      price?: number;
      imageBase64?: string;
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

Rules:
1. "title": 4 to 9 words, natural search keywords buyers actually type (material, style, color if visible in photo, item type). NEVER guess or invent a brand name unless it is clearly legible in the photo — better to be accurately generic than wrong. No ALL CAPS, no spammy emojis.
2. "description": 3 to 4 short, calm, nonchalant lines:
   - 1 relaxed, matter-of-fact opening sentence stating what it is and its honest condition (no hype, no exclamation marks, no salesy fluff).
   - 2 short bullet points ("• ...") covering practical details visible in the photo (material, color/finish, everyday use).
   - Final line: "Price is firm (${roundedPrice}$). Local pickup."
3. Keep the tone genuinely calm, nonchalant, and informative — like a normal person casually listing items while moving. Never sound like an ad or a bot.

Return ONLY valid JSON (no markdown fences):
{
  "title": "...",
  "description": "..."
}`;

    const parts: Array<Record<string, unknown>> = [{ text: prompt }];
    if (imageBase64 && imageBase64.startsWith("data:image/")) {
      const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");
      parts.push({
        inline_data: {
          mime_type: "image/jpeg",
          data: base64Data,
        },
      });
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            temperature: 0.4,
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
      data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
    const cleaned = rawText.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(cleaned) as {
      title?: string;
      description?: string;
    };

    return NextResponse.json({
      title: parsed.title || `${itemName} (${condition})`,
      description:
        parsed.description ||
        `${itemName} in ${condition} condition.\n• Clean and ready for a new home\n• Price is firm (${roundedPrice}$). Local pickup.`,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
