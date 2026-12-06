"use client";

import { useState } from "react";
import {
  BuyerInquiry,
  ClearanceReport,
  InventoryItem,
  MarketplaceListing,
  PickupSchedule,
  PilotMetrics,
  Property,
  ProviderBooking,
  Room,
  RoomVideo,
  ServiceProvider,
  approveItem,
  completeVideoUpload,
  createBooking,
  createListing,
  createProperty,
  createRoom,
  createVideoUpload,
  getClearanceReport,
  getPilotMetrics,
  listBookings,
  listInquiries,
  listItems,
  listListings,
  listPickups,
  listProperties,
  listProviders,
  listRoomVideos,
  listRooms,
  login,
  publishListing,
  register,
} from "../../lib/api";

export default function PortalPage() {
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [isRegister, setIsRegister] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [properties, setProperties] = useState<Property[]>([]);
  const [selectedProperty, setSelectedProperty] = useState<Property | null>(null);
  const [propName, setPropName] = useState("");
  const [propAddress, setPropAddress] = useState("");

  const [rooms, setRooms] = useState<Room[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);
  const [roomName, setRoomName] = useState("");
  const [videos, setVideos] = useState<RoomVideo[]>([]);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [listingItemId, setListingItemId] = useState<string>("");
  const [listingPlatform, setListingPlatform] = useState("ebay");
  const [listingTitle, setListingTitle] = useState("");
  const [listingPrice, setListingPrice] = useState("");
  const [inquiries, setInquiries] = useState<BuyerInquiry[]>([]);
  const [pickups, setPickups] = useState<PickupSchedule[]>([]);
  const [providers, setProviders] = useState<ServiceProvider[]>([]);
  const [bookings, setBookings] = useState<ProviderBooking[]>([]);
  const [bookingProviderId, setBookingProviderId] = useState("");
  const [bookingDate, setBookingDate] = useState("");
  const [report, setReport] = useState<ClearanceReport | null>(null);
  const [pilotMetrics, setPilotMetrics] = useState<PilotMetrics | null>(null);

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      if (isRegister) {
        await register(email, fullName, password);
      }
      const res = await login(email, password);
      setToken(res.access_token);
      const props = await listProperties(res.access_token);
      setProperties(props);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    }
  }

  async function handleSelectProperty(prop: Property) {
    if (!token) return;
    setSelectedProperty(prop);
    const [r, i, rep, pm, l, inq, pck, prv, bkg] = await Promise.all([
      listRooms(token, prop.id),
      listItems(token, prop.id),
      getClearanceReport(token, prop.id),
      getPilotMetrics(token, prop.id),
      listListings(token, prop.id),
      listInquiries(token, prop.id),
      listPickups(token, prop.id),
      listProviders(token),
      listBookings(token, prop.id),
    ]);
    setRooms(r);
    setItems(i);
    setListings(l);
    setInquiries(inq);
    setPickups(pck);
    setProviders(prv);
    setBookings(bkg);
    setReport(rep);
    setPilotMetrics(pm);
  }

  async function handleCreateProperty(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    const prop = await createProperty(token, propName, propAddress);
    setProperties([...properties, prop]);
    setPropName("");
    setPropAddress("");
    await handleSelectProperty(prop);
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !selectedProperty) return;
    const room = await createRoom(token, selectedProperty.id, roomName);
    setRooms([...rooms, room]);
    setRoomName("");
  }

  async function handleApprove(itemId: number, disposition: string) {
    if (!token || !selectedProperty) return;
    setError(null);
    try {
      await approveItem(token, selectedProperty.id, itemId, disposition);
      await handleSelectProperty(selectedProperty);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approval failed");
    }
  }

  if (!token) {
    return (
      <main>
        <p className="eyebrow">MOVINGON · FAMILY PORTAL</p>
        <h1>{isRegister ? "Create your account" : "Sign in"}</h1>
        {error && <p style={{ color: "#b91c1c" }}>{error}</p>}
        <form onSubmit={handleAuth} style={{ display: "grid", gap: "0.75rem", maxWidth: 360 }}>
          {isRegister && (
            <input
              placeholder="Full name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          )}
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button className="button" type="submit">
            {isRegister ? "Create account" : "Sign in"}
          </button>
        </form>
        <p className="note">
          <button type="button" onClick={() => setIsRegister(!isRegister)}>
            {isRegister ? "Already have an account? Sign in" : "Need an account? Register"}
          </button>
        </p>
      </main>
    );
  }

  return (
    <main>
      <p className="eyebrow">MOVINGON · FAMILY PORTAL</p>
      <h1>Your Properties</h1>
      {error && <p style={{ color: "#b91c1c" }}>{error}</p>}

      <form onSubmit={handleCreateProperty} style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
        <input
          placeholder="Property name"
          value={propName}
          onChange={(e) => setPropName(e.target.value)}
          required
        />
        <input
          placeholder="Address"
          value={propAddress}
          onChange={(e) => setPropAddress(e.target.value)}
          required
        />
        <button className="button" type="submit">
          Add property
        </button>
      </form>

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1.5rem" }}>
        {properties.map((p) => (
          <button
            key={p.id}
            type="button"
            className="button"
            onClick={() => handleSelectProperty(p)}
          >
            {p.name}
          </button>
        ))}
      </div>

      {selectedProperty && (
        <section>
          <h2>{selectedProperty.name}</h2>
          <p className="note">{selectedProperty.address}</p>

          <h3>Rooms ({rooms.length})</h3>
          <form onSubmit={handleCreateRoom} style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
            <input
              placeholder="Room name (e.g. Living Room)"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              required
            />
            <button className="button" type="submit">
              Add room
            </button>
          </form>
          <ul>
            {rooms.map((r) => (
              <li key={r.id} style={{ marginBottom: "0.25rem" }}>
                <button
                  className="button secondary"
                  type="button"
                  onClick={async () => {
                    if (!token || !selectedProperty) return;
                    setSelectedRoomId(r.id);
                    const v = await listRoomVideos(token, selectedProperty.id, r.id);
                    setVideos(v);
                  }}
                >
                  {r.name}
                </button>
              </li>
            ))}
          </ul>

          {selectedRoomId !== null && (
            <div style={{ marginTop: "1rem", marginBottom: "1rem" }}>
              <h4>Room Videos & AI Detection</h4>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!token || !selectedProperty || selectedRoomId === null || !videoFile) return;
                  setError(null);
                  setUploadingVideo(true);
                  try {
                    const { video, upload_url } = await createVideoUpload(
                      token,
                      selectedProperty.id,
                      selectedRoomId,
                      videoFile.name,
                      videoFile.type || "video/mp4"
                    );
                    await fetch(upload_url, {
                      method: "PUT",
                      headers: { "Content-Type": videoFile.type || "video/mp4" },
                      body: videoFile,
                    });
                    await completeVideoUpload(token, selectedProperty.id, selectedRoomId, video.id);
                    const [v, updatedItems] = await Promise.all([
                      listRoomVideos(token, selectedProperty.id, selectedRoomId),
                      listItems(token, selectedProperty.id),
                    ]);
                    setVideos(v);
                    setItems(updatedItems);
                    setVideoFile(null);
                  } catch (err) {
                    setError((err as Error).message);
                  } finally {
                    setUploadingVideo(false);
                  }
                }}
                style={{ display: "flex", gap: "0.5rem", marginBottom: "0.75rem", alignItems: "center" }}
              >
                <input
                  type="file"
                  accept="video/*"
                  onChange={(e) => setVideoFile(e.target.files?.[0] ?? null)}
                  required
                />
                <button className="button" type="submit" disabled={uploadingVideo || !videoFile}>
                  {uploadingVideo ? "Uploading..." : "Upload & Detect"}
                </button>
              </form>
              <ul>
                {videos.map((v) => (
                  <li key={v.id}>
                    {v.filename} — <strong>{v.status}</strong>
                    {v.frame_count !== null ? ` (${v.frame_count} frames)` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <h3>Inventory ({items.length})</h3>
          <ul>
            {items.map((item) => (
              <li key={item.id} style={{ marginBottom: "0.5rem" }}>
                <strong>{item.name}</strong> — {item.disposition}
                {item.estimated_value !== null ? ` ($${item.estimated_value})` : ""}
                {item.requires_human_review ? " [Needs review]" : ""}
                <div style={{ display: "inline-flex", gap: "0.25rem", marginLeft: "0.5rem" }}>
                  {(["sell", "keep", "donate", "remove"] as const).map((d) => (
                    <button key={d} type="button" onClick={() => handleApprove(item.id, d)}>
                      {d}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>

          <h3>Marketplace Listings ({listings.length})</h3>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!token || !selectedProperty || !listingItemId) return;
              setError(null);
              try {
                await createListing(token, selectedProperty.id, Number(listingItemId), {
                  platform: listingPlatform,
                  title: listingTitle,
                  description: `${listingTitle} (${listingPlatform})`,
                  price: Number(listingPrice),
                });
                setListings(await listListings(token, selectedProperty.id));
                setListingTitle("");
                setListingPrice("");
              } catch (err) {
                setError((err as Error).message);
              }
            }}
            style={{ display: "flex", gap: "0.5rem", marginBottom: "0.75rem", flexWrap: "wrap" }}
          >
            <select
              value={listingItemId}
              onChange={(e) => setListingItemId(e.target.value)}
              required
            >
              <option value="">Select sell-approved item</option>
              {items
                .filter((it) => it.disposition === "sell")
                .map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name}
                  </option>
                ))}
            </select>
            <select value={listingPlatform} onChange={(e) => setListingPlatform(e.target.value)}>
              <option value="ebay">eBay</option>
              <option value="facebook_marketplace">Facebook Marketplace</option>
              <option value="craigslist">Craigslist</option>
            </select>
            <input
              placeholder="Listing title"
              value={listingTitle}
              onChange={(e) => setListingTitle(e.target.value)}
              required
            />
            <input
              type="number"
              step="0.01"
              placeholder="Price"
              value={listingPrice}
              onChange={(e) => setListingPrice(e.target.value)}
              required
            />
            <button className="button" type="submit">
              Draft listing
            </button>
          </form>
          <ul>
            {listings.map((l) => (
              <li key={l.id} style={{ marginBottom: "0.25rem" }}>
                <strong>{l.title}</strong> ({l.platform}) — ${l.price} [{l.status}]
                {l.status === "draft" && (
                  <button
                    className="button secondary"
                    type="button"
                    style={{ marginLeft: "0.5rem" }}
                    onClick={async () => {
                      if (!token || !selectedProperty) return;
                      await publishListing(token, selectedProperty.id, l.id);
                      setListings(await listListings(token, selectedProperty.id));
                    }}
                  >
                    Publish
                  </button>
                )}
              </li>
            ))}
          </ul>

          <h3>Logistics &amp; Service Providers</h3>
          <p className="note">
            Inquiries: {inquiries.length} · Pickups: {pickups.length} · Bookings: {bookings.length}
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!token || !selectedProperty || !bookingProviderId || !bookingDate) return;
              setError(null);
              try {
                const provider = providers.find((p) => p.id === Number(bookingProviderId));
                await createBooking(token, selectedProperty.id, {
                  provider_id: Number(bookingProviderId),
                  service_type: provider?.service_type || "moving",
                  scheduled_date: bookingDate,
                });
                setBookings(await listBookings(token, selectedProperty.id));
                setBookingDate("");
              } catch (err) {
                setError((err as Error).message);
              }
            }}
            style={{ display: "flex", gap: "0.5rem", marginBottom: "0.75rem", flexWrap: "wrap" }}
          >
            <select
              value={bookingProviderId}
              onChange={(e) => setBookingProviderId(e.target.value)}
              required
            >
              <option value="">Select service provider</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.service_type})
                </option>
              ))}
            </select>
            <input
              type="date"
              value={bookingDate}
              onChange={(e) => setBookingDate(e.target.value)}
              required
            />
            <button className="button" type="submit">
              Book provider
            </button>
          </form>
          <ul>
            {bookings.map((b) => (
              <li key={b.id}>
                Provider #{b.provider_id} ({b.service_type}) — {b.scheduled_date} [{b.status}]
              </li>
            ))}
          </ul>

          {report && (
            <div>
              <h3>Clearance &amp; Financial Report</h3>
              <p>
                Gross sales: ${report.gross_sales_proceeds} · Fees: ${report.service_fees} ·
                Removal: ${report.removal_expenses} · <strong>Net: ${report.net_proceeds}</strong>
              </p>
              <p>Status: {report.clearance_complete ? "Complete" : "In progress"}</p>
            </div>
          )}

          {pilotMetrics && (
            <div>
              <h3>Pilot Validation Metrics</h3>
              <p>
                Rooms: {pilotMetrics.total_rooms} · Items: {pilotMetrics.total_items} ·
                Automation: {pilotMetrics.automation_percentage}% ·
                Listings: {pilotMetrics.listings_generated} ·
                Sold: {pilotMetrics.items_sold} ({pilotMetrics.sales_conversion_rate}%)
              </p>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
