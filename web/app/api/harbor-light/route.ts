import { NextRequest, NextResponse } from "next/server";

export interface DonationPickupRequest {
  id: string;
  propertyAddress: string;
  sellerName: string;
  sellerEmail: string;
  sellerPhone: string;
  preferredDates: string[];
  items: Array<{
    id: number;
    name: string;
    category: string;
    condition: string;
    estimatedValue: number;
  }>;
  totalEstimatedValue: number;
  status: "pending" | "confirmed" | "completed";
  confirmedDate?: string | null;
  createdAt: string;
}

// In-memory store for Harbor Light Project intake queue (persists per server instance)
const donationQueue: DonationPickupRequest[] = [];

export async function GET() {
  return NextResponse.json({
    requests: [...donationQueue].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    ),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Partial<DonationPickupRequest>;
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      return NextResponse.json(
        { error: "At least one donated item is required." },
        { status: 400 }
      );
    }

    const totalEstimatedValue = items.reduce(
      (sum, item) => sum + (Number(item.estimatedValue) || 0),
      0
    );

    const record: DonationPickupRequest = {
      id: `hl-${Date.now()}`,
      propertyAddress: body.propertyAddress?.trim() || "Property address on file",
      sellerName: body.sellerName?.trim() || "MovingOn Seller",
      sellerEmail: body.sellerEmail?.trim() || "",
      sellerPhone: body.sellerPhone?.trim() || "",
      preferredDates: Array.isArray(body.preferredDates) ? body.preferredDates : [],
      items,
      totalEstimatedValue,
      status: "pending",
      confirmedDate: null,
      createdAt: new Date().toISOString(),
    };

    donationQueue.push(record);

    // Notify Harbor Light intake email if configured
    const resendKey = process.env.RESEND_API_KEY;
    const harborEmail = process.env.HARBOR_LIGHT_EMAIL || process.env.NOTIFY_EMAIL_TO;
    if (resendKey && harborEmail) {
      const itemLines = items
        .map((i) => `- ${i.name} (${i.category}, ${i.condition}) — Est. $${i.estimatedValue}`)
        .join("\n");
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.NOTIFY_EMAIL_FROM || "MovingOn <notifications@resend.dev>",
          to: [harborEmail],
          subject: `Harbor Light Donation Pickup: ${items.length} items ($${totalEstimatedValue})`,
          text: `New donation pickup request from ${record.sellerName} (${record.propertyAddress}).\n\nItems:\n${itemLines}\n\nTotal Estimated Value: $${totalEstimatedValue}`,
        }),
      }).catch(() => {});
    }

    return NextResponse.json({ request: record }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { id, status, confirmedDate } = (await req.json()) as {
      id?: string;
      status?: "pending" | "confirmed" | "completed";
      confirmedDate?: string | null;
    };

    const idx = donationQueue.findIndex((r) => r.id === id);
    if (idx === -1) {
      return NextResponse.json({ error: "Donation request not found." }, { status: 404 });
    }

    if (status) donationQueue[idx].status = status;
    if (confirmedDate !== undefined) donationQueue[idx].confirmedDate = confirmedDate;

    return NextResponse.json({ request: donationQueue[idx] });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
