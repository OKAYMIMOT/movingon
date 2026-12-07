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
      dateTimes = {},
      propertyAddress = "",
      buyerMessage,
      history = [],
    } = (await req.json()) as {
      itemName?: string;
      condition?: string;
      price?: number;
      selectedDates?: string[];
      dateTimes?: Record<string, string>;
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

    const roundedPrice =
      price && price > 0 ? Math.max(5, Math.round(price / 5) * 5) : 0;

    const datesText =
      selectedDates.length > 0
        ? selectedDates
            .map((d) => (dateTimes[d] ? `${d} (${dateTimes[d]})` : d))
            .join(", ")
        : "flexible upcoming dates";

    const prompt = `You are an automated seller assistant on Facebook Marketplace / eBay / Craigslist for MovingOn.
Item: "${itemName}"
Condition: "${condition || "good"}"
Price: ${roundedPrice}$
Seller's ONLY available pickup dates and times: ${datesText}
Pickup area: ${propertyAddress || "local pickup"}

Recent conversation:
${history.map((m) => `${m.role.toUpperCase()}: ${m.text}`).join("\n")}
BUYER: ${buyerMessage}

Write a casual, natural, human-sounding seller reply (1-2 short sentences) that:
1. Starts with "Hey" (never "Hi" or "Hello") ONLY on the first message (if there is prior conversation, don't greet again).
2. Uses a calm, laid-back everyday tone — avoid exclamation marks, emojis, or overly enthusiastic bot-like phrasing.
3. Never spell out the word "dollars" — always write prices like ${roundedPrice}$ (number followed by $).
4. Do NOT repeat the price or condition if you already stated them earlier in the conversation. Only mention condition or price if the buyer asks about them.
5. The price (${roundedPrice}$) is strictly FIRM on all items. If the buyer asks to go lower or makes a lower offer, politely decline and state that the price is firm.
6. Share the seller's available pickup dates and time windows (${datesText}) when discussing pickup or availability.
7. If the buyer confirms one of the available pickup dates/times, confirm the pickup and let them know you'll send the exact address before they head over.

Return ONLY valid JSON (no markdown fences):
{
  "reply": "your seller reply text",
  "pickupConfirmed": true or false,
  "confirmedDate": "YYYY-MM-DD (time window) or null"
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
