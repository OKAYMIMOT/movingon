import { NextRequest, NextResponse } from "next/server";
import { cleanJsonText, generateStructuredJson } from "../../../lib/aiProvider";
import { sendPickupConfirmedNotifications } from "../../../lib/notifications";

export async function POST(req: NextRequest) {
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
      sellerEmail,
      sellerPhone,
    } = (await req.json()) as {
      itemName?: string;
      condition?: string;
      price?: number;
      selectedDates?: string[];
      dateTimes?: Record<string, string>;
      propertyAddress?: string;
      buyerMessage?: string;
      history?: Array<{ role: "buyer" | "seller"; text: string }>;
      sellerEmail?: string;
      sellerPhone?: string;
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
              return dateTimes[d] ? `${short} from ${dateTimes[d]}` : short;
            })
            .join(", ")
        : "flexible upcoming dates";

    // Only expose general city/neighborhood to the AI — NEVER pass the street address so it can never leak
    const generalArea = (() => {
      if (!propertyAddress) return "local pickup";
      const parts = propertyAddress
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      return parts.length >= 2 ? parts.slice(1).join(", ") : "local pickup";
    })();

    const prompt = `You are an automated seller assistant on Facebook Marketplace / eBay / Craigslist for MovingOn.
Item: "${itemName}"
Condition: "${condition || "good"}"
Price: ${roundedPrice}$
Seller's ONLY available pickup dates and times: ${datesText}
General pickup area (city/neighborhood ONLY): ${generalArea}

Recent conversation:
${history.map((m) => `${m.role.toUpperCase()}: ${m.text}`).join("\n")}
BUYER: ${buyerMessage}

Write a very short, chill, nonchalant, human-sounding seller reply (1 short sentence, ~5-15 words; only use 2 very brief sentences if answering multiple questions) that:
1. Starts with "Hey" (never "Hi" or "Hello") ONLY on the first message (if there is prior conversation, don't greet again).
2. Sounds genuinely nonchalant and effortless — answer only what the buyer asked with zero filler, fluff, or small talk; no exclamation marks or emojis.
3. Uses clean formatting, proper capitalization, spacing, and punctuation (start sentences with a capital letter and end cleanly with a period or question mark).
4. NEVER use parentheses "(" or ")" anywhere in your reply — write dates and times naturally like "12/11 from 9am-5pm".
5. NEVER mention an estate sale or where the item came from.
6. NEVER include the year when mentioning dates — always write short dates like 12/10 or 01/07 (never 2026-12-10 or 01/07/2027).
7. Never spell out the word "dollars" — always write prices like ${roundedPrice}$ (number followed by $).
8. Do NOT repeat the price or condition if you already stated them earlier in the conversation. Only mention condition or price if the buyer asks about them.
9. The price (${roundedPrice}$) is strictly FIRM on all items. If the buyer asks to go lower or makes a lower offer, briefly decline and say the price is firm.
10. Whenever discussing pickup, availability, or scheduling, phrase it like "It's available for pick up on ${datesText}" (never say "I can do local pickup on"), without parentheses.
11. NEVER share or mention a street address or house number in your reply. If the buyer asks where pickup is, only mention the general area (${generalArea}).
12. If the buyer confirms one of the available pickup dates/times, briefly confirm it like "Sounds good, let me know when you're heading over and I'll send the address." (never include an address in that message).

Return ONLY valid JSON (no markdown fences):
{
  "reply": "your seller reply text",
  "pickupConfirmed": true or false,
  "confirmedDate": "MM/DD time window or null"
}`;

    const { rawText, providerUsed } = await generateStructuredJson({
      prompt,
      temperature: 0.3,
    });

    const cleaned = cleanJsonText(rawText);
    const parsed = JSON.parse(cleaned) as {
      reply?: string;
      pickupConfirmed?: boolean;
      confirmedDate?: string | null;
    };

    const pickupConfirmed = Boolean(parsed.pickupConfirmed);
    let notifications = { emailSent: false, smsSent: false };
    if (pickupConfirmed) {
      notifications = await sendPickupConfirmedNotifications({
        itemName: itemName || "item",
        buyerMessage,
        agreedPrice: typeof price === "number" ? price : null,
        sellerEmail,
        sellerPhone,
      });
    }

    return NextResponse.json({
      reply:
        parsed.reply ||
        `Hey, it's available for pick up on ${datesText}.`,
      pickupConfirmed,
      confirmedDate: parsed.confirmedDate || null,
      notifications,
      provider: providerUsed,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
