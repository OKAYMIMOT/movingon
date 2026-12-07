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
      condition,
      price,
      selectedDates = [],
      propertyAddress = "",
      buyerMessage,
      history = [],
    } = (await req.json()) as {
      itemName?: string;
      condition?: string;
      price?: number;
      selectedDates?: string[];
      propertyAddress?: string;
      buyerMessage?: string;
      history?: Array<{ role: "buyer" | "seller"; text: string }>;
    };

    if (!itemName || !buyerMessage) {
      return NextResponse.json(
        { error: "itemName and buyerMessage are required" },
        { status: 400 }
      );
    }

    const datesText =
      selectedDates.length > 0
        ? selectedDates.join(", ")
        : "flexible upcoming dates";

    const prompt = `You are an automated seller assistant on Facebook Marketplace / eBay / Craigslist for MovingOn.
Item: "${itemName}"
Condition: "${condition || "good"}"
Price: $${price ?? 0}
Seller's ONLY available pickup dates: ${datesText}
Pickup area: ${propertyAddress || "local pickup"}

Recent conversation:
${history.map((m) => `${m.role.toUpperCase()}: ${m.text}`).join("\n")}
BUYER: ${buyerMessage}

Write a casual, natural, human-sounding seller reply (1-2 short sentences) that:
1. Starts with "Hey" (never "Hi" or "Hello") if greeting.
2. Uses a calm, laid-back everyday tone — avoid exclamation marks, emojis, or overly enthusiastic bot-like phrasing.
3. Confirms availability if asked.
4. Accurately answers basic questions about the item's condition (${condition || "good"}) and price ($${price ?? 0}).
5. Always mentions the seller's available pickup dates (${datesText}) when discussing pickup or availability.
6. If the buyer confirms one of the available pickup dates, confirm the pickup and let them know you'll send the exact address before they head over.

Return ONLY valid JSON (no markdown fences):
{
  "reply": "your seller reply text",
  "pickupConfirmed": true or false,
  "confirmedDate": "YYYY-MM-DD or null"
}`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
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
      reply?: string;
      pickupConfirmed?: boolean;
      confirmedDate?: string | null;
    };

    return NextResponse.json({
      reply:
        parsed.reply ||
        `Hey, yeah the ${itemName} (${condition || "good"} condition) is still available. Pickup works on ${datesText}.`,
      pickupConfirmed: Boolean(parsed.pickupConfirmed),
      confirmedDate: parsed.confirmedDate || null,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
