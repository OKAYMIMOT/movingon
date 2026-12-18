import { NextRequest, NextResponse } from "next/server";
import { consumeAiCredit } from "../../../lib/aiCredits";
import { cleanJsonText, generateStructuredJson } from "../../../lib/aiProvider";
import { sendPickupConfirmedNotifications } from "../../../lib/notifications";
import { checkRateLimit } from "../../../lib/rateLimit";
import { requireAuth } from "../../../lib/requireAuth";

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, { route: "marketplace-reply", limit: 30 });
  if (limited) return limited;
  const unauth = await requireAuth(req);
  if (unauth) return unauth;
  const creditBlocked = await consumeAiCredit(req, "marketplace_reply");
  if (creditBlocked) return creditBlocked;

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

    const todayIso = new Date().toISOString().slice(0, 10);
    const upcomingDates = [...selectedDates]
      .filter((d) => Boolean(d) && d >= todayIso)
      .sort();
    const sortedDates = upcomingDates.length > 0 ? upcomingDates : [...selectedDates].filter(Boolean).sort();
    const cleanTime = (t?: string) => (t || "").replace(/[()]/g, "").trim();

    // Only pass the next 5 upcoming dates to the LLM so it never dumps a wall of dates
    const nextDates = sortedDates.slice(0, 5);
    const datesText = nextDates
      .map((d) => {
        const short = formatShortDate(d);
        const t = cleanTime(dateTimes[d]);
        return t ? `${short} from ${t}` : short;
      })
      .join(", ");

    const fullPickupAddress = (propertyAddress || "").trim();
    // Extract the town / city name from the user's MovingOn property address
    const generalArea = (() => {
      if (!fullPickupAddress) return "local pickup";
      const parts = fullPickupAddress
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const stripStateZip = (s: string) =>
        s
          .replace(/\b[A-Z]{2}\s*\d{5}(?:-\d{4})?\b/i, "")
          .replace(/\b\d{5}(?:-\d{4})?\b/, "")
          .replace(
            /\b(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b$/i,
            ""
          )
          .trim();

      if (parts.length === 1) {
        const cleaned = stripStateZip(parts[0]);
        return cleaned && !/^\d/.test(cleaned) ? cleaned : "local pickup";
      }

      const last = parts[parts.length - 1];
      const lastIsStateOrZip =
        /^(?:[A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?$/i.test(last) ||
        /^\d{5}(?:-\d{4})?$/.test(last) ||
        /^(?:usa|united states)$/i.test(last);

      if (lastIsStateOrZip && parts.length >= 2) {
        let idx = parts.length - 2;
        if (/^(?:usa|united states)$/i.test(last) && idx >= 1) {
          const prev = parts[idx];
          if (
            /^(?:[A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?$/i.test(prev) ||
            /^\d{5}(?:-\d{4})?$/.test(prev)
          ) {
            idx -= 1;
          }
        }
        const city = stripStateZip(parts[idx]);
        if (city && !/^\d/.test(city)) return city;
      }

      const candidate = stripStateZip(parts[1]);
      return candidate && !/^\d/.test(candidate) ? candidate : "local pickup";
    })();

    const prompt = `You are an automated seller assistant on Facebook Marketplace / eBay / Craigslist for MovingOn.
Item: "${itemName}"
Condition: "${condition || "good"}"
Price: ${roundedPrice}$
Seller's ONLY available pickup dates and times: ${datesText || "not specified yet (ask the buyer what day and time works best for them)"}
General pickup town (for early inquiries): ${generalArea}
Full pickup address (ONLY share once the buyer is serious/committed to picking up and asks for the address/meet-up location or says they are ready to head over): ${fullPickupAddress || generalArea}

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
10. Pickup dates & times rules (CRITICAL — keep it realistic and natural):
   - If the buyer ONLY asks "Is this still available?" (or similar general interest without asking about pickup times), DO NOT list any dates or times. Just confirm it's available and ask when works for them (e.g. "Hey, yep it's still available. When were you looking to pick it up?").
   - ONLY share pickup dates/times when the buyer specifically asks when they can pick it up, asks your availability, or suggests a day/time.
   - Even when they DO ask when they can pick it up, NEVER list more than 2-3 upcoming dates or a short range (e.g. "I'm free 12/18 or 12/19 from 9am-5pm." or "Most days this week from 9am-5pm work."). Never dump a long list of every date.
   - If the buyer proposes a day/time that matches one of the seller's available windows, just confirm it without listing other dates.
11. Address & meet-up location rules:
   - If the buyer asks what area, town, city, or general location pickup is in (or before they are clearly serious and ready to head over), NEVER share the street address — give the town (${generalArea}), e.g. "Pickup is in ${generalArea}."
   - Once the buyer is serious and committed to picking up (for example, they agreed to buy/pick up or confirmed a pickup time) AND they ask for the meet-up location, address, where to go, or any variant of that (or say they are ready to head over / on their way), send them the full pickup address (${fullPickupAddress || generalArea}).
12. If the buyer confirms one of the available pickup dates/times (and is not yet asking for the address or saying they are ready to head over right now), reply: "Sounds good, let me know when you are ready to head over and I will send the address."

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
        "Hey, yep it's still available. When were you looking to pick it up?",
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
