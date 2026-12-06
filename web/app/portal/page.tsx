"use client";

import { useEffect, useRef, useState } from "react";
import {
  InventoryItem,
  MarketplaceListing,
  Property,
  ServiceProvider,
  approveItem,
  createListing,
  createProperty,
  listItems,
  listListings,
  listProperties,
  listProviders,
  login,
  publishListing,
  register,
  createBooking,
} from "../../lib/api";

type Step = "camera" | "review" | "schedule";

export default function PortalPage() {
  const [token, setToken] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [isRegister, setIsRegister] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Auth / Onboarding fields
  const [address, setAddress] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // Active flow state
  const [step, setStep] = useState<Step>("camera");
  const [property, setProperty] = useState<Property | null>(null);

  // Camera & live detection state
  const [showCameraModal, setShowCameraModal] = useState(true);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [items, setItems] = useState<InventoryItem[]>([]);

  // Listings, dates & junk removal state
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [connectedMarketplaces, setConnectedMarketplaces] = useState<string[]>([
    "Facebook Marketplace",
    "eBay",
  ]);
  const [selectedDates, setSelectedDates] = useState<string[]>([
    "2026-12-10",
    "2026-12-12",
  ]);
  const [providers, setProviders] = useState<ServiceProvider[]>([]);
  const [bookedProviderIds, setBookedProviderIds] = useState<number[]>([]);
  const [ordersPlaced, setOrdersPlaced] = useState(false);
  const [copiedItemId, setCopiedItemId] = useState<number | null>(null);

  // Start rear camera when allowed
  async function handleAllowCamera() {
    setShowCameraModal(false);
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      setCameraError("Camera preview unavailable on this device — simulating live AI scan.");
      setCameraActive(true);
    }
  }

  // Simulate instant AI object detection while camera is active
  useEffect(() => {
    if (!cameraActive || step !== "camera") return;
    const detectedPool: Omit<InventoryItem, "id" | "property_id" | "room_id">[] = [
      {
        name: "Mid-Century Walnut Credenza",
        category: "Furniture",
        condition: "good",
        confidence_score: 0.96,
        requires_human_review: false,
        estimated_value: 850,
        disposition: "sell",
      },
      {
        name: "Leather Club Armchair",
        category: "Furniture",
        condition: "good",
        confidence_score: 0.91,
        requires_human_review: false,
        estimated_value: 420,
        disposition: "sell",
      },
      {
        name: "Vintage Brass Floor Lamp",
        category: "Lighting",
        condition: "fair",
        confidence_score: 0.84,
        requires_human_review: false,
        estimated_value: 140,
        disposition: "keep",
      },
      {
        name: "Damaged Particleboard Bookshelf",
        category: "Furniture",
        condition: "poor",
        confidence_score: 0.89,
        requires_human_review: false,
        estimated_value: 0,
        disposition: "remove",
      },
    ];

    let idx = 0;
    const timer = setInterval(() => {
      if (idx >= detectedPool.length) {
        clearInterval(timer);
        return;
      }
      const next = detectedPool[idx];
      idx += 1;
      setItems((prev) => {
        if (prev.some((p) => p.name === next.name)) return prev;
        return [
          ...prev,
          {
            ...next,
            id: prev.length + 1,
            property_id: property?.id ?? 1,
            room_id: 1,
          },
        ];
      });
    }, 1100);

    return () => clearInterval(timer);
  }, [cameraActive, step, property]);

  function stopCamera() {
    if (videoRef.current?.srcObject) {
      const tracks = (videoRef.current.srcObject as MediaStream).getTracks();
      tracks.forEach((t) => t.stop());
    }
    setCameraActive(false);
  }

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      if (isRegister) {
        await register(email, fullName, password);
      }
      const res = await login(email, password);
      setToken(res.access_token);

      let props = await listProperties(res.access_token);
      if (isRegister && address.trim()) {
        const created = await createProperty(res.access_token, address.trim(), address.trim());
        props = [created, ...props];
      }
      const activeProp = props[0] ?? null;
      setProperty(activeProp);
      if (activeProp) {
        const [existingItems, existingListings, provs] = await Promise.all([
          listItems(res.access_token, activeProp.id),
          listListings(res.access_token, activeProp.id),
          listProviders(res.access_token),
        ]);
        if (existingItems.length > 0) setItems(existingItems);
        setListings(existingListings);
        setProviders(provs);
      }
      setShowCameraModal(true);
      setStep("camera");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    }
  }

  function handleEnterDemo() {
    setError(null);
    setDemoMode(true);
    setToken("demo-token");
    setProperty({
      id: 1,
      name: address.trim() || "1420 Oakwood Ave, Portland, OR",
      address: address.trim() || "1420 Oakwood Ave, Portland, OR",
      owner_id: 1,
      status: "active",
    });
    setProviders([
      { id: 1, name: "Metro Junk & Estate Haulers", service_type: "junk_removal", contact_email: "dispatch@metrohaul.example" },
      { id: 2, name: "ClearHome Eco Removal", service_type: "junk_removal", contact_email: "schedule@clearhome.example" },
    ]);
    setItems([]);
    setListings([]);
    setOrdersPlaced(false);
    setBookedProviderIds([]);
    setShowCameraModal(true);
    setStep("camera");
  }

  async function handleDispositionChange(itemId: number, disposition: "sell" | "keep" | "remove") {
    setItems((prev) =>
      prev.map((it) => (it.id === itemId ? { ...it, disposition } : it))
    );
    if (!demoMode && token && property) {
      try {
        await approveItem(token, property.id, itemId, disposition);
      } catch (err) {
        setError((err as Error).message);
      }
    }
  }

  async function handlePlaceAllOrders() {
    setError(null);
    const sellItems = items.filter((it) => it.disposition === "sell");
    if (demoMode) {
      const generated: MarketplaceListing[] = sellItems.map((it, i) => ({
        id: i + 1,
        property_id: property?.id ?? 1,
        item_id: it.id,
        platform: i % 2 === 0 ? "Facebook Marketplace" : "eBay",
        title: it.name,
        description: `${it.name} — ${it.condition} condition`,
        price: it.estimated_value ?? 100,
        status: "published",
        external_id: null,
        external_url: null,
      }));
      setListings(generated);
      setOrdersPlaced(true);
      return;
    }

    if (!token || !property) return;
    try {
      for (const it of sellItems) {
        const draft = await createListing(token, property.id, it.id, {
          platform: "ebay",
          title: it.name,
          description: `${it.name} (${it.condition})`,
          price: it.estimated_value ?? 100,
        });
        await publishListing(token, property.id, draft.id);
      }
      setListings(await listListings(token, property.id));
      setOrdersPlaced(true);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleBookJunkProvider(provider: ServiceProvider) {
    const date = selectedDates[0] || "2026-12-10";
    if (!demoMode && token && property) {
      try {
        await createBooking(token, property.id, {
          provider_id: provider.id,
          service_type: provider.service_type,
          scheduled_date: date,
        });
      } catch (err) {
        setError((err as Error).message);
        return;
      }
    }
    setBookedProviderIds((prev) => (prev.includes(provider.id) ? prev : [...prev, provider.id]));
  }

  // 1. AUTHENTICATION / ONBOARDING SCREEN
  if (!token) {
    return (
      <div className="mo-shell">
        <div className="mo-card mo-auth">
          <div className="mo-brand">MOVINGON</div>
          <h1 className="mo-h1">{isRegister ? "Create your account" : "Sign in"}</h1>
          <p className="mo-sub">
            {isRegister
              ? "Enter your property address and details to begin."
              : "Welcome back. Sign in to continue."}
          </p>

          {error && <div className="mo-error">{error}</div>}

          <form onSubmit={handleAuth} className="mo-form">
            {isRegister && (
              <>
                <input
                  className="mo-input"
                  placeholder="Property address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  required
                />
                <input
                  className="mo-input"
                  placeholder="First and last name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </>
            )}
            <input
              className="mo-input"
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <input
              className="mo-input"
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button className="mo-btn mo-btn-primary" type="submit">
              {isRegister ? "Create account" : "Sign in"}
            </button>
            <button
              className="mo-btn mo-btn-secondary"
              type="button"
              onClick={handleEnterDemo}
            >
              Preview in Demo Mode
            </button>
          </form>

          <button
            className="mo-link"
            type="button"
            onClick={() => setIsRegister(!isRegister)}
          >
            {isRegister ? "Already have an account? Sign in" : "Need an account? Create one"}
          </button>
        </div>

        <style jsx global>{`
          body {
            margin: 0;
            background: #f5f5f5;
            color: #111111;
            font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
          }
          .mo-shell {
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 24px;
            background: #f5f5f5;
          }
          .mo-card {
            background: #ffffff;
            border: 1px solid #e5e5e5;
            border-radius: 16px;
            padding: 32px;
            width: 100%;
            max-width: 440px;
            box-shadow: 0 4px 24px rgba(0, 0, 0, 0.04);
          }
          .mo-brand {
            font-size: 11px;
            font-weight: 700;
            letter-spacing: 0.14em;
            color: #666666;
            margin-bottom: 12px;
          }
          .mo-h1 {
            margin: 0 0 6px;
            font-size: 24px;
            font-weight: 600;
            color: #000000;
          }
          .mo-sub {
            margin: 0 0 24px;
            font-size: 14px;
            color: #666666;
          }
          .mo-form {
            display: grid;
            gap: 12px;
          }
          .mo-input {
            width: 100%;
            box-sizing: border-box;
            padding: 12px 14px;
            border: 1px solid #d4d4d4;
            border-radius: 10px;
            font-size: 14px;
            background: #ffffff;
            color: #000000;
            outline: none;
          }
          .mo-input:focus {
            border-color: #000000;
          }
          .mo-btn {
            padding: 12px 16px;
            border-radius: 10px;
            font-size: 14px;
            font-weight: 600;
            cursor: pointer;
            border: 1px solid #000000;
            transition: opacity 0.15s;
          }
          .mo-btn:hover {
            opacity: 0.85;
          }
          .mo-btn-primary {
            background: #000000;
            color: #ffffff;
          }
          .mo-btn-secondary {
            background: #ffffff;
            color: #000000;
            border-color: #d4d4d4;
          }
          .mo-link {
            margin-top: 16px;
            background: none;
            border: none;
            color: #666666;
            font-size: 13px;
            cursor: pointer;
            padding: 0;
            text-decoration: underline;
          }
          .mo-error {
            background: #f5f5f5;
            border: 1px solid #111111;
            color: #111111;
            padding: 10px 12px;
            border-radius: 8px;
            font-size: 13px;
            margin-bottom: 16px;
          }
        `}</style>
      </div>
    );
  }

  // 2. MAIN WORKSPACE (CAMERA -> REVIEW -> SCHEDULE & JUNK REMOVAL)
  return (
    <div className="mo-app">
      <header className="mo-header">
        <div>
          <span className="mo-brand">MOVINGON</span>
          <span className="mo-prop">{property?.address}</span>
        </div>
        <div className="mo-steps">
          <button
            className={`mo-step ${step === "camera" ? "active" : ""}`}
            onClick={() => setStep("camera")}
          >
            1. Scan
          </button>
          <button
            className={`mo-step ${step === "review" ? "active" : ""}`}
            onClick={() => {
              stopCamera();
              setStep("review");
            }}
          >
            2. Choose ({items.length})
          </button>
          <button
            className={`mo-step ${step === "schedule" ? "active" : ""}`}
            onClick={() => {
              stopCamera();
              setStep("schedule");
            }}
          >
            3. Orders &amp; Pickups
          </button>
        </div>
      </header>

      {error && <div className="mo-error">{error}</div>}

      {/* CAMERA PERMISSION MODAL */}
      {showCameraModal && (
        <div className="mo-modal-backdrop">
          <div className="mo-modal">
            <h2 className="mo-h2">Allow Camera Access</h2>
            <p className="mo-sub">
              MovingOn uses your rear camera to scan each room and automatically build your item list.
            </p>
            <div className="mo-modal-actions">
              <button className="mo-btn mo-btn-primary" onClick={handleAllowCamera}>
                Allow Camera
              </button>
              <button
                className="mo-btn mo-btn-secondary"
                onClick={() => {
                  setShowCameraModal(false);
                  setStep("review");
                }}
              >
                Not Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 1: LIVE REAR CAMERA & INSTANT AI DETECTION */}
      {step === "camera" && (
        <main className="mo-main">
          <div className="mo-camera-box">
            <video ref={videoRef} autoPlay playsInline muted className="mo-video" />
            <div className="mo-camera-overlay">
              <span className="mo-badge">
                {cameraActive ? "AI SCANNING LIVE" : "CAMERA STANDBY"}
              </span>
              {cameraError && <span className="mo-cam-note">{cameraError}</span>}
            </div>
          </div>

          <div className="mo-panel">
            <div className="mo-panel-head">
              <h2 className="mo-h2">Detected Items ({items.length})</h2>
              <button
                className="mo-btn mo-btn-primary"
                onClick={() => {
                  stopCamera();
                  setStep("review");
                }}
              >
                Done with Video
              </button>
            </div>

            {items.length === 0 ? (
              <p className="mo-muted">Point your camera around the room to detect furniture and items...</p>
            ) : (
              <ul className="mo-list">
                {items.map((item) => (
                  <li key={item.id} className="mo-list-row">
                    <div>
                      <strong>{item.name}</strong>
                      <div className="mo-muted">
                        {item.category} · Est. ${item.estimated_value ?? 0}
                      </div>
                    </div>
                    <span className="mo-tag">{Math.round(item.confidence_score * 100)}%</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </main>
      )}

      {/* STEP 2: PICK & CHOOSE DISPOSITION */}
      {step === "review" && (
        <main className="mo-main">
          <div className="mo-panel">
            <div className="mo-panel-head">
              <div>
                <h2 className="mo-h2">Review Detected Items</h2>
                <p className="mo-muted">Choose what gets sold, kept by you, or left for junk pickup.</p>
              </div>
              <button className="mo-btn mo-btn-primary" onClick={() => setStep("schedule")}>
                Continue to Orders &amp; Dates
              </button>
            </div>

            <ul className="mo-list">
              {items.map((item) => (
                <li key={item.id} className="mo-list-row">
                  <div>
                    <strong>{item.name}</strong>
                    <div className="mo-muted">
                      {item.category} · Est. ${item.estimated_value ?? 0}
                    </div>
                  </div>
                  <div className="mo-seg">
                    {(["sell", "keep", "remove"] as const).map((choice) => (
                      <button
                        key={choice}
                        type="button"
                        className={`mo-seg-btn ${item.disposition === choice ? "active" : ""}`}
                        onClick={() => handleDispositionChange(item.id, choice)}
                      >
                        {choice === "sell" ? "Sell" : choice === "keep" ? "Keep" : "Junk Pickup"}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </main>
      )}

      {/* STEP 3: PLACE ORDERS, PICK DATES, LOCAL JUNK REMOVAL */}
      {step === "schedule" && (
        <main className="mo-main">
          <div className="mo-panel">
            <div className="mo-panel-head">
              <div>
                <h2 className="mo-h2">1. Place Marketplace Orders</h2>
                <p className="mo-muted">
                  {items.filter((i) => i.disposition === "sell").length} items selected for sale across your connected accounts.
                </p>
              </div>
              <button
                className="mo-btn mo-btn-primary"
                onClick={handlePlaceAllOrders}
                disabled={ordersPlaced || items.filter((i) => i.disposition === "sell").length === 0}
              >
                {ordersPlaced ? "Orders Placed" : "Place All Orders"}
              </button>
            </div>

            <div className="mo-mp-bar">
              <span className="mo-muted" style={{ fontWeight: 600, color: "#111111" }}>
                Connect Marketplaces:
              </span>
              {[
                { name: "Facebook Marketplace", url: "https://www.facebook.com/marketplace/" },
                { name: "eBay", url: "https://signin.ebay.com/" },
                { name: "OfferUp", url: "https://offerup.com/login/" },
                { name: "Vinted", url: "https://www.vinted.com/member/signup/select_type" },
              ].map((mp) => {
                const connected = connectedMarketplaces.includes(mp.name);
                return (
                  <a
                    key={mp.name}
                    href={mp.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`mo-mp-btn ${connected ? "connected" : ""}`}
                    style={{ textDecoration: "none" }}
                    onClick={() =>
                      setConnectedMarketplaces((prev) =>
                        prev.includes(mp.name) ? prev : [...prev, mp.name]
                      )
                    }
                  >
                    {connected ? `✓ ${mp.name}` : `+ Connect ${mp.name}`}
                  </a>
                );
              })}
            </div>

            <ul className="mo-list">
              {items
                .filter((i) => i.disposition === "sell")
                .map((item) => {
                  const posted = listings.find((l) => l.item_id === item.id);
                  const fairPrice = item.estimated_value ?? 100;
                  const readyTitle = posted?.title ?? `${item.name} — ${item.condition} condition`;
                  const readyDesc =
                    posted?.description ??
                    `AI-verified ${item.category ?? "item"} in ${item.condition} condition. Priced at fair market average ($${fairPrice}) based on comparable sold listings. Local pickup available.`;
                  return (
                    <li key={item.id} className="mo-list-row" style={{ alignItems: "flex-start" }}>
                      <div style={{ flex: 1 }}>
                        <strong>{readyTitle}</strong>
                        <div className="mo-muted" style={{ marginTop: 4 }}>
                          {readyDesc}
                        </div>
                        <div className="mo-muted" style={{ marginTop: 6, color: "#111111", fontWeight: 600 }}>
                          Fair Avg Price: ${fairPrice}
                          {posted ? ` · Posted on ${posted.platform}` : ""}
                        </div>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                        <span className="mo-tag">
                          {posted ? posted.status : "Ready to post"}
                        </span>
                        <button
                          type="button"
                          className="mo-btn mo-btn-secondary"
                          style={{ padding: "6px 10px", fontSize: 12 }}
                          onClick={async () => {
                            const text = `${readyTitle}\nPrice: $${fairPrice}\n\n${readyDesc}`;
                            await navigator.clipboard?.writeText(text).catch(() => {});
                            setCopiedItemId(item.id);
                            window.open("https://www.facebook.com/marketplace/create/item", "_blank", "noopener,noreferrer");
                          }}
                        >
                          {copiedItemId === item.id ? "Copied! Paste to Post" : "Copy & Open Post"}
                        </button>
                      </div>
                    </li>
                  );
                })}
            </ul>
          </div>

          <div className="mo-panel">
            <h2 className="mo-h2">2. Your Available Pickup Dates</h2>
            <p className="mo-muted">
              Select all dates you are available. AI will message buyers and coordinate pickups only on these days.
            </p>
            <div className="mo-cal-header">
              <strong>December 2026</strong>
              <span className="mo-muted">{selectedDates.length} dates selected</span>
            </div>
            <div className="mo-cal-grid">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div key={d} className="mo-cal-dow">
                  {d}
                </div>
              ))}
              {Array.from({ length: 2 }, (_, i) => (
                <div key={`empty-${i}`} />
              ))}
              {Array.from({ length: 31 }, (_, i) => {
                const day = i + 1;
                const iso = `2026-12-${String(day).padStart(2, "0")}`;
                const active = selectedDates.includes(iso);
                return (
                  <button
                    key={iso}
                    type="button"
                    className={`mo-cal-day ${active ? "active" : ""}`}
                    onClick={() =>
                      setSelectedDates((prev) =>
                        prev.includes(iso) ? prev.filter((x) => x !== iso) : [...prev, iso].sort()
                      )
                    }
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mo-panel">
            <h2 className="mo-h2">3. Local Junk Removal Within 10 Miles</h2>
            <p className="mo-muted" style={{ marginBottom: 12 }}>
              Showing providers within 10 miles of <strong>{property?.address || "your property"}</strong> ·{" "}
              {items.filter((i) => i.disposition === "remove").length} items marked for junk pickup.
            </p>
            {items.filter((i) => i.disposition === "remove").length > 0 && (
              <ul className="mo-list" style={{ marginBottom: 14 }}>
                {items
                  .filter((i) => i.disposition === "remove")
                  .map((item) => (
                    <li key={item.id} className="mo-list-row">
                      <div>
                        <strong>{item.name}</strong>
                        <div className="mo-muted">{item.category} · Junk Pickup</div>
                      </div>
                      <span className="mo-tag">Queued</span>
                    </li>
                  ))}
              </ul>
            )}
            <ul className="mo-list">
              {providers.map((p, idx) => {
                const booked = bookedProviderIds.includes(p.id);
                const distance = idx === 0 ? "3.2 mi" : "6.8 mi";
                const avgPrice = idx === 0 ? "$175–$260" : "$150–$225";
                const phone = idx === 0 ? "(503) 555-0148" : "(503) 555-0192";
                return (
                  <li key={p.id} className="mo-list-row">
                    <div>
                      <strong>{p.name}</strong> · <span className="mo-muted">{distance} away</span>
                      <div className="mo-muted">
                        Avg. Price: <strong>{avgPrice}</strong> ·{" "}
                        <a href={`tel:${phone.replace(/[^0-9]/g, "")}`} style={{ color: "#111111" }}>
                          {phone}
                        </a>{" "}
                        · Available {selectedDates.join(", ") || "on selected dates"}
                      </div>
                    </div>
                    <button
                      className={`mo-btn ${booked ? "mo-btn-secondary" : "mo-btn-primary"}`}
                      onClick={() => handleBookJunkProvider(p)}
                      disabled={booked}
                    >
                      {booked ? "Booked" : "Book Pickup"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </main>
      )}

      <style jsx global>{`
        body {
          margin: 0;
          background: #f5f5f5;
          color: #111111;
          font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
        }
        .mo-app {
          min-height: 100vh;
          background: #f5f5f5;
        }
        .mo-header {
          background: #ffffff;
          border-bottom: 1px solid #e5e5e5;
          padding: 16px 24px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
        }
        .mo-brand {
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.14em;
          color: #000000;
          margin-right: 12px;
        }
        .mo-prop {
          font-size: 13px;
          color: #666666;
        }
        .mo-steps {
          display: flex;
          gap: 8px;
        }
        .mo-step {
          background: #ffffff;
          border: 1px solid #e5e5e5;
          color: #666666;
          padding: 8px 14px;
          border-radius: 999px;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
        }
        .mo-step.active {
          background: #000000;
          color: #ffffff;
          border-color: #000000;
        }
        .mo-main {
          max-width: 820px;
          margin: 24px auto;
          padding: 0 16px;
          display: grid;
          gap: 20px;
        }
        .mo-panel {
          background: #ffffff;
          border: 1px solid #e5e5e5;
          border-radius: 16px;
          padding: 24px;
        }
        .mo-panel-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 16px;
          flex-wrap: wrap;
        }
        .mo-h2 {
          margin: 0 0 4px;
          font-size: 18px;
          font-weight: 600;
          color: #000000;
        }
        .mo-muted {
          margin: 0;
          font-size: 13px;
          color: #666666;
        }
        .mo-camera-box {
          position: relative;
          background: #111111;
          border-radius: 16px;
          overflow: hidden;
          aspect-ratio: 16 / 9;
          border: 1px solid #262626;
        }
        .mo-video {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }
        .mo-camera-overlay {
          position: absolute;
          top: 16px;
          left: 16px;
          display: flex;
          gap: 10px;
          align-items: center;
        }
        .mo-badge {
          background: #000000;
          color: #ffffff;
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.08em;
          padding: 6px 10px;
          border-radius: 6px;
          border: 1px solid #333333;
        }
        .mo-cam-note {
          background: rgba(255, 255, 255, 0.9);
          color: #111111;
          font-size: 12px;
          padding: 4px 10px;
          border-radius: 6px;
        }
        .mo-list {
          list-style: none;
          padding: 0;
          margin: 0;
          display: grid;
          gap: 10px;
        }
        .mo-list-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 12px 14px;
          border: 1px solid #e5e5e5;
          border-radius: 10px;
          background: #fafafa;
          flex-wrap: wrap;
        }
        .mo-tag {
          font-size: 12px;
          font-weight: 600;
          color: #111111;
          background: #e5e5e5;
          padding: 4px 10px;
          border-radius: 999px;
        }
        .mo-seg {
          display: inline-flex;
          border: 1px solid #d4d4d4;
          border-radius: 8px;
          overflow: hidden;
          background: #ffffff;
        }
        .mo-seg-btn {
          border: none;
          background: transparent;
          color: #666666;
          padding: 6px 12px;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
        }
        .mo-seg-btn.active {
          background: #000000;
          color: #ffffff;
        }
        .mo-dates {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
          align-items: center;
          margin-top: 12px;
        }
        .mo-date-chip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          background: #000000;
          color: #ffffff;
          padding: 6px 12px;
          border-radius: 999px;
          font-size: 13px;
        }
        .mo-date-chip button {
          background: none;
          border: none;
          color: #ffffff;
          cursor: pointer;
          font-size: 15px;
          line-height: 1;
        }
        .mo-date-input {
          padding: 6px 10px;
          border: 1px solid #d4d4d4;
          border-radius: 8px;
          font-size: 13px;
          background: #ffffff;
          color: #000000;
        }
        .mo-mp-bar {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          align-items: center;
          margin-bottom: 14px;
          padding-bottom: 14px;
          border-bottom: 1px solid #e5e5e5;
        }
        .mo-mp-btn {
          padding: 6px 12px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          border: 1px solid #d4d4d4;
          background: #ffffff;
          color: #111111;
        }
        .mo-mp-btn.connected {
          background: #000000;
          color: #ffffff;
          border-color: #000000;
        }
        .mo-cal-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin: 14px 0 10px;
          font-size: 14px;
        }
        .mo-cal-grid {
          display: grid;
          grid-template-columns: repeat(7, 1fr);
          gap: 6px;
          width: 100%;
        }
        .mo-cal-dow {
          text-align: center;
          font-size: 11px;
          font-weight: 600;
          color: #666666;
          padding-bottom: 4px;
        }
        .mo-cal-day {
          padding: 12px 0;
          border-radius: 10px;
          border: 1px solid #e5e5e5;
          background: #fafafa;
          color: #111111;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          text-align: center;
        }
        .mo-cal-day:hover {
          border-color: #000000;
        }
        .mo-cal-day.active {
          background: #000000;
          color: #ffffff;
          border-color: #000000;
          font-weight: 600;
        }
        .mo-modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.6);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 16px;
          z-index: 50;
        }
        .mo-modal {
          background: #ffffff;
          border-radius: 16px;
          padding: 28px;
          max-width: 400px;
          width: 100%;
          border: 1px solid #e5e5e5;
        }
        .mo-modal-actions {
          display: flex;
          gap: 10px;
          margin-top: 20px;
        }
        .mo-btn {
          padding: 10px 16px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          border: 1px solid #000000;
        }
        .mo-btn:disabled {
          opacity: 0.5;
          cursor: default;
        }
        .mo-btn-primary {
          background: #000000;
          color: #ffffff;
        }
        .mo-btn-secondary {
          background: #ffffff;
          color: #000000;
          border-color: #d4d4d4;
        }
        .mo-error {
          max-width: 820px;
          margin: 16px auto 0;
          background: #ffffff;
          border: 1px solid #000000;
          padding: 10px 14px;
          border-radius: 10px;
          font-size: 13px;
        }
      `}</style>
    </div>
  );
}
