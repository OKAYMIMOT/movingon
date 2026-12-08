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

    const formatShortDate = (iso: string) => {
      const m = iso.match(/^\d{4}-(\d{2})-(\d{2})$/);
      return m ? `${m[1]}/${m[2]}` : iso.replace(/\/\d{4}$/, "");
    };

    const datesText =
      selectedDates.length > 0
        ? selectedDates
            .map((d) => {
              const short = formatShortDate(d);
              return dateTimes[d] ? `${short} (${dateTimes[d]})` : short;
            })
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

Write a genuinely nonchalant, informative, human-sounding seller reply (1-2 short sentences) that:
1. Starts with "Hey" (never "Hi" or "Hello") ONLY on the first message (if there is prior conversation, don't greet again).
2. Uses a chill, genuinely nonchalant everyday tone — informative and helpful, never stiff, salesy, or overly enthusiastic; no exclamation marks or emojis.
3. NEVER include the year when mentioning dates — always write short dates like 12/10 or 01/07 (never 2026-12-10 or 01/07/2027).
4. Never spell out the word "dollars" — always write prices like ${roundedPrice}$ (number followed by $).
5. Do NOT repeat the price or condition if you already stated them earlier in the conversation. Only mention condition or price if the buyer asks about them.
6. The price (${roundedPrice}$) is strictly FIRM on all items. If the buyer asks to go lower or makes a lower offer, casually decline and let them know the price is firm.
7. Share the seller's available pickup dates and time windows (${datesText}) when discussing pickup or availability.
8. If the buyer confirms one of the available pickup dates/times, casually confirm the pickup and let them know you'll send the exact address before they head over.

Return ONLY valid JSON (no markdown fences):
{
  "reply": "your seller reply text",
  "pickupConfirmed": true or false,
  "confirmedDate": "MM/DD (time window) or null"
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
