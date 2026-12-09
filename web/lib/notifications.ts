interface PickupNotificationPayload {
  itemName: string;
  buyerMessage: string;
  agreedPrice?: number | null;
  sellerEmail?: string | null;
  sellerPhone?: string | null;
}

/**
 * Sends Email (Resend) and SMS (Twilio) notifications when a buyer confirms pickup.
 * Uses the seller's account email/phone if provided, falling back to env vars.
 * Gracefully skips any channel whose environment variables are not configured.
 */
export async function sendPickupConfirmedNotifications({
  itemName,
  buyerMessage,
  agreedPrice,
  sellerEmail,
  sellerPhone,
}: PickupNotificationPayload): Promise<{ emailSent: boolean; smsSent: boolean }> {
  const priceText = agreedPrice ? ` ($${agreedPrice})` : "";
  const subject = `MovingOn: Pickup Confirmed for ${itemName}${priceText}`;
  const bodyText = `A buyer just confirmed pickup for "${itemName}"${priceText}.\n\nBuyer message: "${buyerMessage}"`;

  let emailSent = false;
  let smsSent = false;

  // 1. Email via Resend
  const resendKey = process.env.RESEND_API_KEY;
  const emailTo = sellerEmail?.trim() || process.env.NOTIFY_EMAIL_TO;
  const emailFrom = process.env.NOTIFY_EMAIL_FROM || "MovingOn <notifications@resend.dev>";

  if (resendKey && emailTo) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: emailFrom,
          to: [emailTo],
          subject,
          text: bodyText,
        }),
      });
      emailSent = res.ok;
      if (!res.ok) {
        console.warn("Resend email notification failed:", res.status, await res.text());
      }
    } catch (err) {
      console.warn("Resend email notification error:", err);
    }
  }

  // 2. SMS via Twilio
  const twilioSid = process.env.TWILIO_ACCOUNT_SID;
  const twilioToken = process.env.TWILIO_AUTH_TOKEN;
  const twilioFrom = process.env.TWILIO_FROM_NUMBER;
  const smsTo = sellerPhone?.trim() || process.env.NOTIFY_SMS_TO;

  if (twilioSid && twilioToken && twilioFrom && smsTo) {
    try {
      const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString("base64");
      const params = new URLSearchParams({
        To: smsTo,
        From: twilioFrom,
        Body: `${subject}\n${buyerMessage}`,
      });
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: params.toString(),
        }
      );
      smsSent = res.ok;
      if (!res.ok) {
        console.warn("Twilio SMS notification failed:", res.status, await res.text());
      }
    } catch (err) {
      console.warn("Twilio SMS notification error:", err);
    }
  }

  return { emailSent, smsSent };
}
