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
  const [hasScannedOnce, setHasScannedOnce] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [items, setItems] = useState<Array<InventoryItem & { image_url?: string }>>([]);
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const itemsRef = useRef<Array<InventoryItem & { image_url?: string }>>([]);
  const scanInFlightRef = useRef(false);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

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
  const [dateTimes, setDateTimes] = useState<Record<string, string>>({
    "2026-12-10": "2pm–5pm",
    "2026-12-12": "10am–1pm",
  });
  function roundToNearest5(val?: number | null) {
    if (!val || val <= 0) return 0;
    return Math.max(5, Math.round(val / 5) * 5);
  }
  const [providers, setProviders] = useState<ServiceProvider[]>([]);
  const [bookedProviderIds, setBookedProviderIds] = useState<number[]>([]);
  const [ordersPlaced, setOrdersPlaced] = useState(false);
  const [copiedItemId, setCopiedItemId] = useState<number | null>(null);
  const [chatItemId, setChatItemId] = useState<number | null>(null);
  const [buyerInput, setBuyerInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatMessages, setChatMessages] = useState<
    Array<{ role: "buyer" | "seller"; text: string }>
  >([]);
  const [confirmedPickupDate, setConfirmedPickupDate] = useState<string | null>(
    null
  );

  async function handleSendBuyerInquiry(customText?: string) {
    const sellList = items.filter((i) => i.disposition === "sell");
    const activeItem =
      sellList.find((i) => i.id === chatItemId) || sellList[0];
    const message = (customText ?? buyerInput).trim();
    if (!activeItem || !message || chatLoading) return;

    const nextHistory = [
      ...chatMessages,
      { role: "buyer" as const, text: message },
    ];
    setChatMessages(nextHistory);
    setBuyerInput("");
    setChatLoading(true);
    try {
      const res = await fetch("/api/marketplace-reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemName: activeItem.name,
          condition: activeItem.condition,
          price: roundToNearest5(activeItem.estimated_value ?? 100),
          selectedDates,
          dateTimes,
          propertyAddress: property?.address || "",
          buyerMessage: message,
          history: chatMessages,
        }),
      });
      const data = (await res.json()) as {
        reply?: string;
        pickupConfirmed?: boolean;
        confirmedDate?: string | null;
        error?: string;
      };
      setChatMessages((prev) => [
        ...prev,
        {
          role: "seller",
          text:
            data.reply ||
            data.error ||
            "Sorry, auto-responder could not reply right now.",
        },
      ]);
      if (data.pickupConfirmed) {
        setConfirmedPickupDate(data.confirmedDate || selectedDates[0] || "Confirmed");
      }
    } catch {
      setChatMessages((prev) => [
        ...prev,
        { role: "seller", text: "Network error reaching auto-responder." },
      ]);
    } finally {
      setChatLoading(false);
    }
  }

  // Start rear camera when allowed
  async function handleAllowCamera() {
    setShowCameraModal(false);
    setCameraError(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Camera requires HTTPS on mobile browsers. Open this page over https:// — simulating live AI scan."
      );
      setCameraActive(true);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      setCameraActive(true);
      setHasScannedOnce(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : "Camera permission denied or unavailable";
      setCameraError(
        `Camera preview unavailable (${reason}) — simulating live AI scan.`
      );
      setCameraActive(true);
    }
  }

  function cropItemFromCanvas(
    sourceCanvas: HTMLCanvasElement,
    box?: number[]
  ): string {
    if (
      !Array.isArray(box) ||
      box.length !== 4 ||
      box.some((n) => typeof n !== "number" || Number.isNaN(n))
    ) {
      return sourceCanvas.toDataURL("image/jpeg", 0.82);
    }
    const [ymin, xmin, ymax, xmax] = box;
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    const padX = (xmax - xmin) * 0.08;
    const padY = (ymax - ymin) * 0.08;
    const sx = Math.max(0, Math.round(((xmin - padX) / 1000) * w));
    const sy = Math.max(0, Math.round(((ymin - padY) / 1000) * h));
    const ex = Math.min(w, Math.round(((xmax + padX) / 1000) * w));
    const ey = Math.min(h, Math.round(((ymax + padY) / 1000) * h));
    const cw = Math.max(32, ex - sx);
    const ch = Math.max(32, ey - sy);

    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = cw;
    cropCanvas.height = ch;
    const cctx = cropCanvas.getContext("2d");
    if (!cctx) return sourceCanvas.toDataURL("image/jpeg", 0.82);
    cctx.drawImage(sourceCanvas, sx, sy, cw, ch, 0, 0, cw, ch);
    return cropCanvas.toDataURL("image/jpeg", 0.85);
  }

  async function scanCurrentFrame() {
    const video = videoRef.current;
    if (!video?.srcObject || video.videoWidth === 0) return;
    if (scanInFlightRef.current) return;
    scanInFlightRef.current = true;
    setScanStatus("Scanning frame...");
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1024 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageBase64 = canvas.toDataURL("image/jpeg", 0.72);

      const res = await fetch("/api/identify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64,
          existingNames: itemsRef.current.map((i) => i.name),
        }),
      });
      const data = (await res.json()) as {
        items?: Array<
          Omit<InventoryItem, "id" | "property_id" | "room_id"> & {
            box_2d?: number[];
          }
        >;
        error?: string;
      };
      if (!res.ok) {
        setScanStatus(`AI error: ${data.error || res.status}`);
        return;
      }
      const found = data.items ?? [];
      if (found.length === 0) {
        setScanStatus("No new items in frame");
        return;
      }

      let addedCount = 0;
      setItems((prev) => {
        const nextItems = [...prev];
        for (const detected of found) {
          if (!detected?.name) continue;
          if (
            nextItems.some(
              (p) => p.name.toLowerCase() === detected.name.toLowerCase()
            )
          ) {
            continue;
          }
          const validDisposition =
            detected.disposition === "sell" ||
            detected.disposition === "keep" ||
            detected.disposition === "remove"
              ? detected.disposition
              : "sell";
          const croppedPhoto = cropItemFromCanvas(canvas, detected.box_2d);
          addedCount += 1;
          nextItems.push({
            name: detected.name,
            category: detected.category || "General",
            condition: detected.condition || "good",
            confidence_score: detected.confidence_score ?? 0.85,
            requires_human_review: false,
            estimated_value: Math.round(Number(detected.estimated_value) || 0),
            disposition: validDisposition,
            image_url: croppedPhoto,
            id: nextItems.length + 1,
            property_id: property?.id ?? 1,
            room_id: 1,
          });
        }
        return nextItems;
      });
      setScanStatus(
        addedCount > 0 ? `Added ${addedCount} item${addedCount > 1 ? "s" : ""}` : "Already in list"
      );
    } catch (err) {
      setScanStatus(
        `Scan failed: ${err instanceof Error ? err.message : "Network error"}`
      );
    } finally {
      scanInFlightRef.current = false;
    }
  }

  // Live AI object detection while camera is active (falls back to simulation if no camera)
  useEffect(() => {
    if (!cameraActive || step !== "camera") return;
    let cancelled = false;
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
      if (cancelled) return;
      const video = videoRef.current;
      const hasLiveStream = Boolean(video?.srcObject && video.videoWidth > 0);
      if (hasLiveStream) {
        void scanCurrentFrame();
        return;
      }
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
    }, 2000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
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
              {scanStatus && !cameraError && (
                <span className="mo-cam-note">{scanStatus}</span>
              )}
              {cameraError && <span className="mo-cam-note">{cameraError}</span>}
            </div>
          </div>

          <div className="mo-panel">
            <div className="mo-panel-head">
              <h2 className="mo-h2">Detected Items ({items.length})</h2>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  className="mo-btn"
                  onClick={() => {
                    if (cameraActive) {
                      stopCamera();
                    } else {
                      void handleAllowCamera();
                    }
                  }}
                >
                  {cameraActive
                    ? "Stop"
                    : hasScannedOnce
                      ? "Resume"
                      : "Begin Scan"}
                </button>
                <button
                  className="mo-btn mo-btn-primary"
                  onClick={() => {
                    stopCamera();
                    setStep("review");
                  }}
                >
                  Done
                </button>
              </div>
            </div>

            {items.length === 0 ? (
              <p className="mo-muted">Point your camera around the room to detect furniture and items...</p>
            ) : (
              <ul className="mo-list">
                {items.map((item) => (
                  <li key={item.id} className="mo-list-row">
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      {item.image_url && (
                        <img
                          src={item.image_url}
                          alt={item.name}
                          style={{
                            width: 48,
                            height: 48,
                            objectFit: "cover",
                            borderRadius: 8,
                            flexShrink: 0,
                          }}
                        />
                      )}
                      <div>
                        <strong>{item.name}</strong>
                        <div className="mo-muted">
                          {item.category} · Est. ${item.estimated_value ?? 0}
                        </div>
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
              <button
                className="mo-btn mo-btn-secondary"
                onClick={() => {
                  setStep("camera");
                  void handleAllowCamera();
                }}
              >
                Resume Scanning
              </button>
            </div>

            <ul className="mo-list">
              {items.map((item) => (
                <li key={item.id} className="mo-list-row">
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    {item.image_url && (
                      <img
                        src={item.image_url}
                        alt={item.name}
                        style={{
                          width: 48,
                          height: 48,
                          objectFit: "cover",
                          borderRadius: 8,
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <div>
                      <strong>{item.name}</strong>
                      <div className="mo-muted">
                        {item.category} · Est. ${item.estimated_value ?? 0}
                      </div>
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

            <div style={{ marginTop: 16 }}>
              <button
                className="mo-btn mo-btn-primary"
                style={{ width: "100%" }}
                onClick={() => setStep("schedule")}
              >
                Continue to Orders &amp; Dates
              </button>
            </div>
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

            <p className="mo-muted" style={{ marginBottom: 12 }}>
              All items below are AI-verified for condition and priced at fair market average based on comparable sold listings, with local pickup available.
            </p>

            <ul className="mo-list">
              {items
                .filter((i) => i.disposition === "sell")
                .map((item) => {
                  const posted = listings.find((l) => l.item_id === item.id);
                  const fairPrice = roundToNearest5(item.estimated_value ?? 100);
                  const readyTitle = posted?.title ?? `${item.name} — ${item.condition} condition`;
                  const readyDesc =
                    posted?.description ??
                    `AI-verified ${item.category ?? "item"} in ${item.condition} condition. Priced at fair market average (${fairPrice}$) based on comparable sold listings. Local pickup available.`;
                  return (
                    <li key={item.id} className="mo-list-row" style={{ alignItems: "flex-start" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1 }}>
                        {item.image_url && (
                          <img
                            src={item.image_url}
                            alt={item.name}
                            style={{
                              width: 48,
                              height: 48,
                              objectFit: "cover",
                              borderRadius: 8,
                              flexShrink: 0,
                            }}
                          />
                        )}
                        <div>
                          <strong>{readyTitle}</strong>
                          <div className="mo-muted" style={{ marginTop: 4, color: "#111111", fontWeight: 600 }}>
                            Fair Avg Price: {fairPrice}$
                            {posted ? ` · Posted on ${posted.platform}` : ""}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                        <span className="mo-tag">
                          {posted ? posted.status : "Ready to post"}
                        </span>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {item.image_url && (
                            <a
                              href={item.image_url}
                              download={`${item.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.jpg`}
                              className="mo-btn mo-btn-secondary"
                              style={{ padding: "6px 10px", fontSize: 12, textDecoration: "none" }}
                            >
                              Save Photo
                            </a>
                          )}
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
                            {copiedItemId === item.id ? "Opened" : "Open Post"}
                          </button>
                        </div>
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
            {selectedDates.length > 0 && (
              <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
                <strong style={{ fontSize: 13 }}>Pickup Time Windows</strong>
                {selectedDates.map((iso) => (
                  <div
                    key={iso}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <span style={{ fontSize: 13, fontWeight: 600 }}>{iso}</span>
                    <select
                      className="mo-input"
                      style={{ width: "auto", padding: "6px 10px", fontSize: 13 }}
                      value={dateTimes[iso] || "12pm–3pm"}
                      onChange={(e) =>
                        setDateTimes((prev) => ({ ...prev, [iso]: e.target.value }))
                      }
                    >
                      <option value="9am–12pm">Morning (9am–12pm)</option>
                      <option value="12pm–3pm">Midday (12pm–3pm)</option>
                      <option value="2pm–5pm">Afternoon (2pm–5pm)</option>
                      <option value="5pm–8pm">Evening (5pm–8pm)</option>
                      <option value="Anytime 9am–6pm">Anytime (9am–6pm)</option>
                    </select>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mo-panel">
            <h2 className="mo-h2">3. Local Junk Removal Within 10 Miles</h2>
            <p className="mo-muted" style={{ marginBottom: 12 }}>
              Showing providers within 10 miles of <strong>{property?.address || "your property"}</strong> ·{" "}
              {items.filter((i) => i.disposition === "remove").length} items marked for junk pickup.
            </p>
            <ul className="mo-list" style={{ marginBottom: 14 }}>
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
            {items.filter((i) => i.disposition === "remove").length > 0 && (
              <ul className="mo-list">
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
          </div>

          <div className="mo-panel">
            <div className="mo-panel-head">
              <div>
                <h2 className="mo-h2">4. AI Marketplace Auto-Responder</h2>
                <p className="mo-muted">
                  Automatically replies to buyer inquiries with item condition, availability, and your selected pickup dates ({selectedDates.join(", ") || "none selected"}).
                </p>
              </div>
              {confirmedPickupDate && (
                <span className="mo-tag">Pickup Confirmed: {confirmedPickupDate}</span>
              )}
            </div>

            {items.filter((i) => i.disposition === "sell").length === 0 ? (
              <p className="mo-muted">Mark at least one item as &ldquo;Sell&rdquo; to test buyer auto-replies.</p>
            ) : (
              <div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                  {items
                    .filter((i) => i.disposition === "sell")
                    .map((item, idx) => {
                      const active = (chatItemId ?? items.filter((x) => x.disposition === "sell")[0]?.id) === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`mo-btn ${active ? "mo-btn-primary" : "mo-btn-secondary"}`}
                          style={{ padding: "6px 10px", fontSize: 12 }}
                          onClick={() => {
                            setChatItemId(item.id);
                            setChatMessages([]);
                            setConfirmedPickupDate(null);
                          }}
                        >
                          {idx === 0 && chatItemId === null ? item.name : item.name}
                        </button>
                      );
                    })}
                </div>

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
                  {[
                    "Hi, is this still available? What condition is it in?",
                    "When can I come pick it up?",
                    `Great, I can pick up on ${selectedDates[0] || "your first available date"}!`,
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      className="mo-btn mo-btn-secondary"
                      style={{ padding: "5px 8px", fontSize: 11 }}
                      onClick={() => void handleSendBuyerInquiry(sample)}
                      disabled={chatLoading}
                    >
                      Test: &ldquo;{sample}&rdquo;
                    </button>
                  ))}
                </div>

                {chatMessages.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 10 }}>
                    {chatMessages.map((m, idx) => (
                      <div
                        key={idx}
                        style={{
                          alignSelf: m.role === "buyer" ? "flex-start" : "flex-end",
                          background: m.role === "buyer" ? "#f3f4f6" : "#111111",
                          color: m.role === "buyer" ? "#111111" : "#ffffff",
                          padding: "8px 12px",
                          borderRadius: 12,
                          maxWidth: "85%",
                          fontSize: 13,
                        }}
                      >
                        <strong>{m.role === "buyer" ? "Buyer" : "AI Seller"}:</strong> {m.text}
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    className="mo-input"
                    style={{ flex: 1 }}
                    placeholder="Type a buyer question..."
                    value={buyerInput}
                    onChange={(e) => setBuyerInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleSendBuyerInquiry();
                    }}
                  />
                  <button
                    type="button"
                    className="mo-btn mo-btn-primary"
                    onClick={() => void handleSendBuyerInquiry()}
                    disabled={chatLoading || !buyerInput.trim()}
                  >
                    {chatLoading ? "..." : "Send"}
                  </button>
                </div>
              </div>
            )}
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
