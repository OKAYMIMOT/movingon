"use client";

import { useEffect, useRef, useState } from "react";
import {
  InventoryItem,
  MarketplaceListing,
  Property,
  ServiceProvider,
  approveItem,
  createInventoryItem,
  createListing,
  createProperty,
  createRoom,
  deleteInventoryItem,
  getPortalState,
  listItems,
  listListings,
  listProperties,
  listProviders,
  listRooms,
  login,
  publishListing,
  register,
  savePortalState,
  createBooking,
  updateInventoryItem,
} from "../../lib/api";

type Step = "camera" | "review" | "schedule";

export default function PortalPage() {
  const [token, setToken] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [isRegister, setIsRegister] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [harborLoading, setHarborLoading] = useState(false);
  const [bookingProviderId, setBookingProviderId] = useState<number | null>(null);
  const localDispositionRef = useRef<Record<number, { value: string; ts: number }>>({});
  useEffect(() => setHydrated(true), []);
  const [error, setError] = useState<string | null>(null);

  // Auth / Onboarding fields
  const [address, setAddress] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [autoDonateDays, setAutoDonateDays] = useState<0 | 7 | 14>(0);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Active flow state
  const [step, setStep] = useState<Step>("camera");
  const [retakeItemId, setRetakeItemId] = useState<number | null>(null);

  function goToStep(nextStep: Step) {
    setStep((prev) => {
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem("movingon_portal_step", nextStep);
        } catch {
          // ignore
        }
        if (prev !== nextStep) {
          window.history.pushState({ moStep: nextStep }, "");
        }
      }
      return nextStep;
    });
  }

  function readCachedItemImages(): Record<number, string> {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem("movingon_item_images");
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveCachedItemImages(list: Array<{ id: number; image_url?: string }>) {
    if (typeof window === "undefined") return;
    try {
      const existing = readCachedItemImages();
      let changed = false;
      for (const it of list) {
        if (it.image_url && existing[it.id] !== it.image_url) {
          existing[it.id] = it.image_url;
          changed = true;
        }
      }
      if (!changed) return;
      const trimmed = Object.fromEntries(Object.entries(existing).slice(-40));
      window.localStorage.setItem("movingon_item_images", JSON.stringify(trimmed));
    } catch {
      // ignore quota errors
    }
  }

  function readUnlistedIds(): Set<number> {
    if (typeof window === "undefined") return new Set();
    try {
      const raw = window.localStorage.getItem("movingon_unlisted_item_ids");
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.filter((x): x is number => typeof x === "number") : []);
    } catch {
      return new Set();
    }
  }

  function addUnlistedIds(ids: number[]) {
    if (typeof window === "undefined" || ids.length === 0) return;
    try {
      const next = readUnlistedIds();
      ids.forEach((id) => next.add(id));
      window.localStorage.setItem("movingon_unlisted_item_ids", JSON.stringify(Array.from(next).slice(-200)));
    } catch {
      // ignore
    }
  }

  function removeUnlistedIds(ids: number[]) {
    if (typeof window === "undefined" || ids.length === 0) return;
    try {
      const next = readUnlistedIds();
      ids.forEach((id) => next.delete(id));
      window.localStorage.setItem("movingon_unlisted_item_ids", JSON.stringify(Array.from(next)));
    } catch {
      // ignore
    }
  }

  function readSavedListings(): MarketplaceListing[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem("movingon_published_listings");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveListingsToStorage(next: MarketplaceListing[]) {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem("movingon_published_listings", JSON.stringify(next));
    } catch {
      // ignore
    }
  }

  function readSavedItems(): Array<InventoryItem & { image_url?: string }> {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem("movingon_saved_items");
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      const cachedImages = readCachedItemImages();
      return parsed.map((it) => ({
        ...it,
        image_url: it.image_url || cachedImages[it.id],
      }));
    } catch {
      return [];
    }
  }

  function saveItemsToStorage(list: Array<InventoryItem & { image_url?: string }>) {
    if (typeof window === "undefined") return;
    try {
      const slim = list.map(({ image_url: _img, ...rest }) => rest);
      window.localStorage.setItem("movingon_saved_items", JSON.stringify(slim));
    } catch {
      // ignore
    }
  }

  // Browser Back button navigates to previous portal step instead of jumping out to Get Started
  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedStep = window.localStorage.getItem("movingon_portal_step") as Step | null;
    const initialStep: Step =
      savedStep === "camera" || savedStep === "review" || savedStep === "schedule"
        ? savedStep
        : "camera";
    window.history.replaceState({ moStep: initialStep }, "");
    const onPopState = (e: PopStateEvent) => {
      const target = e.state?.moStep as Step | undefined;
      if (target === "camera" || target === "review" || target === "schedule") {
        setStep(target);
        try {
          window.localStorage.setItem("movingon_portal_step", target);
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  const [property, setProperty] = useState<Property | null>(null);
  const roomIdRef = useRef<number | null>(null);
  const tokenRef = useRef<string | null>(null);
  const propertyRef = useRef<Property | null>(null);
  const uploadingTempIdsRef = useRef<Set<number>>(new Set());
  const ensureContextPromiseRef = useRef<Promise<{ prop: Property; roomId: number } | null> | null>(null);
  const portalStateUpdatedAtRef = useRef<number>(0);
  const applyingRemoteStateRef = useRef<boolean>(false);
  const portalStateSavingRef = useRef<boolean>(false);
  const portalStateHydratedRef = useRef<boolean>(false);
  const itemEditTimersRef = useRef<Record<string, number>>({});
  const pendingItemEditsRef = useRef<Record<number, { name?: string; estimated_value?: number }>>({});
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);
  useEffect(() => {
    propertyRef.current = property;
    if (property && typeof window !== "undefined") {
      try {
        window.localStorage.setItem("movingon_active_property", JSON.stringify(property));
      } catch {
        // ignore
      }
    }
  }, [property]);

  function cacheActiveRoomId(roomId: number | null) {
    roomIdRef.current = roomId;
    if (roomId && typeof window !== "undefined") {
      try {
        window.localStorage.setItem("movingon_active_room_id", String(roomId));
      } catch {
        // ignore
      }
    }
  }

  function isAuthExpiredError(err: unknown): boolean {
    const msg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
    return (
      msg.includes("401") ||
      msg.includes("unauthorized") ||
      msg.includes("invalid token") ||
      msg.includes("could not validate credentials")
    );
  }

  function handleExpiredSession() {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem("movingon_auth_token");
      } catch {
        // ignore
      }
    }
    tokenRef.current = null;
    setToken(null);
    setError("Your session expired. Please sign in again so phone and desktop stay synced.");
  }

  async function ensurePropertyAndRoom(
    activeTok: string
  ): Promise<{ prop: Property; roomId: number } | null> {
    if (propertyRef.current && roomIdRef.current) {
      return { prop: propertyRef.current, roomId: roomIdRef.current };
    }
    if (ensureContextPromiseRef.current) {
      return ensureContextPromiseRef.current;
    }
    const work = (async (): Promise<{ prop: Property; roomId: number } | null> => {
      try {
        let activeProp = propertyRef.current;
        if (!activeProp) {
          let props = await listProperties(activeTok);
          if (props.length === 0) {
            const created = await createProperty(activeTok, "My Home", "Primary Residence");
            props = [created];
          }
          activeProp = props[0] ?? null;
          if (activeProp) {
            propertyRef.current = activeProp;
            setProperty(activeProp);
          }
        }
        if (!activeProp) return null;

        let activeRoomId = roomIdRef.current;
        if (!activeRoomId) {
          let rooms = await listRooms(activeTok, activeProp.id);
          if (rooms.length === 0) {
            const defaultRoom = await createRoom(activeTok, activeProp.id, "Home Walkthrough");
            rooms = [defaultRoom];
          }
          activeRoomId = rooms[0]?.id ?? null;
          cacheActiveRoomId(activeRoomId);
        }
        if (!activeRoomId) return null;
        return { prop: activeProp, roomId: activeRoomId };
      } catch (err) {
        if (isAuthExpiredError(err)) {
          handleExpiredSession();
        }
        return null;
      } finally {
        ensureContextPromiseRef.current = null;
      }
    })();
    ensureContextPromiseRef.current = work;
    return work;
  }

  async function pushPendingItemToCloud(item: InventoryItem): Promise<void> {
    const activeTok = tokenRef.current;
    if (!activeTok || demoMode) return;
    const tempId = item.id;
    if (tempId <= 1000000000) return;
    if (deletedIdsRef.current.has(tempId)) return;
    if (uploadingTempIdsRef.current.has(tempId)) return;

    uploadingTempIdsRef.current.add(tempId);
    try {
      const ctx = await ensurePropertyAndRoom(activeTok);
      if (!ctx) return;
      const compactImg = await compressForDbSync(item.image_url);
      const saved = await createInventoryItem(activeTok, ctx.prop.id, ctx.roomId, {
        name: item.name,
        category: item.category,
        condition: item.condition,
        confidence_score: item.confidence_score,
        estimated_value: item.estimated_value,
        image_url: compactImg,
        quantity: item.quantity ?? 1,
      });
      if (saved?.id && saved.id !== tempId) {
        if (itemVisualSigRef.current[tempId]) {
          itemVisualSigRef.current[saved.id] = itemVisualSigRef.current[tempId];
        }
        if (itemCapturedAtRef.current[tempId]) {
          itemCapturedAtRef.current[saved.id] = itemCapturedAtRef.current[tempId];
        }
        if (item.image_url) {
          saveCachedItemImages([{ id: saved.id, image_url: item.image_url }]);
        }
        setItems((prev) => {
          const remapped = prev.map((it) =>
            it.id === tempId
              ? { ...it, id: saved.id, property_id: saved.property_id, room_id: saved.room_id }
              : it
          );
          itemsRef.current = remapped;
          return remapped;
        });
      }
    } catch (err) {
      if (isAuthExpiredError(err)) {
        handleExpiredSession();
      }
      // Otherwise automatically retries on the next 2.5s sync cycle
    } finally {
      uploadingTempIdsRef.current.delete(tempId);
    }
  }

  function compressForDbSync(dataUrl?: string | null): Promise<string | null> {
    if (!dataUrl) return Promise.resolve(null);
    if (!dataUrl.startsWith("data:image")) return Promise.resolve(dataUrl);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 720;
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 720, img.naturalHeight || 720));
        const w = Math.max(1, Math.round((img.naturalWidth || 720) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 720) * scale));
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
        if (!ctx) return resolve(dataUrl);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL("image/jpeg", 0.78));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  // Real-time cross-device sync (Phone <-> Desktop): push pending local scans & poll Postgres every 2.5s
  useEffect(() => {
    if (!token || demoMode) return;
    let cancelled = false;
    const syncNow = async () => {
      try {
        const ctx = await ensurePropertyAndRoom(token);
        if (cancelled || !ctx) return;

        // Retry pushing any locally-scanned items (id > 1e9) that haven't reached Postgres yet
        const pendingLocal = itemsRef.current.filter(
          (it) =>
            it.id > 1000000000 &&
            !deletedIdsRef.current.has(it.id) &&
            !uploadingTempIdsRef.current.has(it.id)
        );
        for (const pending of pendingLocal) {
          void pushPendingItemToCloud(pending);
        }

        const [remote, remoteListings, remotePortal] = await Promise.all([
          listItems(token, ctx.prop.id),
          listListings(token, ctx.prop.id).catch(() => null),
          getPortalState(token, ctx.prop.id).catch(() => null),
        ]);
        if (cancelled) return;

        // Sync calendar dates, time windows, polished listings, connected marketplaces, auto-donate days, and phone
        if (
          remotePortal &&
          !portalStateSavingRef.current &&
          remotePortal.updated_at > 0 &&
          remotePortal.updated_at !== portalStateUpdatedAtRef.current &&
          remotePortal.state
        ) {
          portalStateUpdatedAtRef.current = remotePortal.updated_at;
          portalStateHydratedRef.current = true;
          applyingRemoteStateRef.current = true;
          const st = remotePortal.state;
          if (Array.isArray(st.selectedDates)) {
            setSelectedDates(st.selectedDates);
            try {
              window.localStorage.setItem("movingon_selected_dates", JSON.stringify(st.selectedDates));
            } catch {}
          }
          if (st.dateTimes && typeof st.dateTimes === "object") {
            setDateTimes(st.dateTimes);
            try {
              window.localStorage.setItem("movingon_date_times", JSON.stringify(st.dateTimes));
            } catch {}
          }
          if (st.dateHourRanges && typeof st.dateHourRanges === "object") {
            setDateHourRanges(st.dateHourRanges);
            try {
              window.localStorage.setItem(
                "movingon_date_hour_ranges",
                JSON.stringify(st.dateHourRanges)
              );
            } catch {}
          }
          if (st.polishedListings && typeof st.polishedListings === "object") {
            setPolishedListings(st.polishedListings);
            try {
              window.localStorage.setItem("movingon_polished_listings", JSON.stringify(st.polishedListings));
            } catch {}
          }
          if (Array.isArray(st.connectedMarketplaces)) {
            setConnectedMarketplaces(st.connectedMarketplaces);
            try {
              window.localStorage.setItem(
                "movingon_connected_marketplaces",
                JSON.stringify(st.connectedMarketplaces)
              );
            } catch {}
          }
          if (st.autoDonateDays === 0 || st.autoDonateDays === 7 || st.autoDonateDays === 14) {
            setAutoDonateDays(st.autoDonateDays);
            try {
              window.localStorage.setItem("movingon_auto_donate_days", String(st.autoDonateDays));
            } catch {}
          }
          if (typeof st.phone === "string" && st.phone.trim()) {
            setPhone(st.phone);
            try {
              window.localStorage.setItem("movingon_user_phone", st.phone);
            } catch {}
          }
          window.setTimeout(() => {
            applyingRemoteStateRef.current = false;
          }, 0);
        } else if (remotePortal) {
          portalStateHydratedRef.current = true;
        }

        // Sync published listings across devices (source of truth = backend so Unlist / Unlist All mirrors live)
        if (Array.isArray(remoteListings)) {
          const filteredListings = remoteListings.filter(
            (l) => !deletedIdsRef.current.has(l.item_id)
          );
          const seen = new Set<string>();
          const deduped = filteredListings.filter((l) => {
            const k = `${l.platform}::${l.item_id}`;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });
          setListings((prev) => {
            if (
              deduped.length === prev.length &&
              deduped.every(
                (d, idx) =>
                  prev[idx] &&
                  prev[idx].id === d.id &&
                  prev[idx].item_id === d.item_id &&
                  prev[idx].status === d.status
              )
            ) {
              return prev;
            }
            saveListingsToStorage(deduped);
            return deduped;
          });
          setOrdersPlaced(deduped.length > 0);
        }

        const filteredRemote = remote.filter((it) => !deletedIdsRef.current.has(it.id));
        const remoteById = new Map(filteredRemote.map((it) => [it.id, it]));

        setItems((prev) => {
          const prevById = new Map(prev.map((it) => [it.id, it]));
          // Never wipe an existing local photo with a null remote image_url; keep stable ID order so toggling Sell/Keep/Junk never moves items
          const hydratedRemote = [...filteredRemote]
            .sort((a, b) => a.id - b.id)
            .map((r) => {
              const remoteDisp =
                r.disposition === "sell" ||
                r.disposition === "keep" ||
                r.disposition === "remove" ||
                r.disposition === "donate"
                  ? r.disposition
                  : "keep";
              const localOverride = localDispositionRef.current[r.id];
              if (localOverride && remoteDisp === localOverride.value) {
                delete localDispositionRef.current[r.id];
              }
              const useLocal = Boolean(localDispositionRef.current[r.id]);
              const cachedImages = readCachedItemImages();
              const pendingEdit = pendingItemEditsRef.current[r.id];
              return {
                ...r,
                name: pendingEdit?.name !== undefined ? pendingEdit.name : r.name,
                estimated_value:
                  pendingEdit?.estimated_value !== undefined
                    ? pendingEdit.estimated_value
                    : r.estimated_value,
                disposition: useLocal ? localDispositionRef.current[r.id].value : remoteDisp,
                image_url: r.image_url || prevById.get(r.id)?.image_url || cachedImages[r.id],
              };
            });
          const localPending = prev.filter(
            (it) => !remoteById.has(it.id) && it.id > 1000000000
          );
          const merged = [...hydratedRemote, ...localPending];
          const sameLength = merged.length === prev.length;
          const unchanged =
            sameLength &&
            merged.every((m, idx) => {
              const p = prev[idx];
              return (
                p &&
                p.id === m.id &&
                p.name === m.name &&
                p.estimated_value === m.estimated_value &&
                p.disposition === m.disposition &&
                p.image_url === m.image_url
              );
            });
          if (unchanged) return prev;
          itemsRef.current = merged;
          return merged;
        });
      } catch (err) {
        if (isAuthExpiredError(err)) {
          handleExpiredSession();
        }
        // ignore transient network errors
      }
    };
    void syncNow();
    const timer = window.setInterval(() => {
      void syncNow();
    }, 2500);
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void syncNow();
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [token, property, demoMode]);

  // Camera & live detection state
  const [showCameraModal, setShowCameraModal] = useState(true);
  const [cameraActive, setCameraActive] = useState(false);
  const [hasScannedOnce, setHasScannedOnce] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [items, setItems] = useState<Array<InventoryItem & { image_url?: string }>>([]);
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const [scanBoxes, setScanBoxes] = useState<
    Array<{
      id: string;
      label: string;
      box: [number, number, number, number];
      confirmed: boolean;
    }>
  >([]);
  const [captureToast, setCaptureToast] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [scanPhase, setScanPhase] = useState<
    "preparing" | "ready" | "blurry" | "identifying" | "captured"
  >("preparing");
  const [queuedCount, setQueuedCount] = useState(0);
  const [shutterFlash, setShutterFlash] = useState(false);
  const activeWorkersRef = useRef(0);
  const prevAutoSigRef = useRef<Uint8Array | null>(null);
  const frameQueueRef = useRef<
    Array<{
      hiResCanvas: HTMLCanvasElement;
      aiImageBase64: string;
      sharpness: number;
    }>
  >([]);
  const itemFrameQualityRef = useRef<Record<string, number>>({});
  const confirmedUntilRef = useRef<number>(0);
  const lastScannedSigRef = useRef<Uint8Array | null>(null);
  const lastScanTimeRef = useRef<number>(0);
  const smoothTrackBoxRef = useRef<[number, number, number, number]>([
    180, 160, 820, 840,
  ]);
  const itemsRef = useRef<Array<InventoryItem & { image_url?: string }>>([]);
  const scanInFlightRef = useRef(false);

  useEffect(() => {
    itemsRef.current = items;
    if (items.length > 0) {
      saveCachedItemImages(items);
    }
    if (sessionRestoredRef.current) {
      saveItemsToStorage(items);
    }
  }, [items]);

  // Listings, dates & junk removal state
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [connectedMarketplaces, setConnectedMarketplaces] = useState<string[]>([]);
  const [extensionReady, setExtensionReady] = useState(false);
  const mpLoadedRef = useRef(false);

  // Detect MovingOn Auto-Poster Chrome Extension (DOM attribute + message handshake)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const checkDom = () => {
      if (document.documentElement.getAttribute("data-movingon-extension")) {
        setExtensionReady(true);
        return true;
      }
      return false;
    };
    if (checkDom()) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "MOVINGON_EXTENSION_READY") {
        setExtensionReady(true);
      }
    };
    window.addEventListener("message", onMessage);
    window.postMessage({ type: "MOVINGON_PING_EXTENSION" }, "*");
    const poll = window.setInterval(() => {
      if (checkDom()) {
        window.clearInterval(poll);
      } else {
        window.postMessage({ type: "MOVINGON_PING_EXTENSION" }, "*");
      }
    }, 600);
    const stopPoll = window.setTimeout(() => window.clearInterval(poll), 5000);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(poll);
      window.clearTimeout(stopPoll);
    };
  }, []);

  // Restore saved marketplace connections across refreshes & relaunches
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem("movingon_connected_marketplaces");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setConnectedMarketplaces(parsed.filter((x): x is string => typeof x === "string"));
        }
      }
    } catch {
      // ignore storage errors
    } finally {
      mpLoadedRef.current = true;
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !mpLoadedRef.current) return;
    try {
      window.localStorage.setItem(
        "movingon_connected_marketplaces",
        JSON.stringify(connectedMarketplaces)
      );
    } catch {
      // ignore storage errors
    }
  }, [connectedMarketplaces]);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [calendarMonthOffset, setCalendarMonthOffset] = useState<number>(0);
  const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => {
    const suffix = h >= 12 ? "pm" : "am";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return { hour: h, label: `${h12}${suffix}` };
  });

  function formatHourLabel(h: number) {
    const clamped = Math.max(0, Math.min(23, h));
    const suffix = clamped >= 12 ? "pm" : "am";
    const h12 = clamped % 12 === 0 ? 12 : clamped % 12;
    return `${h12}${suffix}`;
  }

  const [dateTimes, setDateTimes] = useState<Record<string, string>>({
    "2026-12-10": "2pm–5pm",
    "2026-12-12": "10am–1pm",
  });
  const [dateHourRanges, setDateHourRanges] = useState<
    Record<string, { start: number; end: number }>
  >({
    "2026-12-10": { start: 14, end: 17 },
    "2026-12-12": { start: 10, end: 13 },
  });

  // Ensure every selected pickup date always has a default time window in dateTimes
  useEffect(() => {
    if (selectedDates.length === 0) return;
    setDateTimes((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const iso of selectedDates) {
        if (!(next[iso] || "").trim()) {
          const range = dateHourRanges[iso] || { start: 9, end: 17 };
          next[iso] = `${formatHourLabel(range.start)}–${formatHourLabel(range.end)}`;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [selectedDates, dateHourRanges]);
  const [moveOutDate, setMoveOutDate] = useState<string>("2026-12-21");

  function getDeadlinePricingInfo() {
    if (!moveOutDate) {
      return { multiplier: 1, label: "Fair Market", daysLeft: 14 };
    }
    const target = new Date(`${moveOutDate}T00:00:00`);
    const now = new Date();
    const daysLeft = Math.max(
      0,
      Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
    );
    if (daysLeft <= 3) {
      return { multiplier: 0.65, label: "Urgent Clearance (-35%)", daysLeft };
    }
    if (daysLeft <= 10) {
      return { multiplier: 0.85, label: "Fast Sell (-15%)", daysLeft };
    }
    return { multiplier: 1, label: "Fair Market", daysLeft };
  }

  function roundToNearest5(val?: number | null) {
    if (!val || val <= 0) return 0;
    const { multiplier } = getDeadlinePricingInfo();
    return Math.max(5, Math.round((val * multiplier) / 5) * 5);
  }
  const [providers, setProviders] = useState<ServiceProvider[]>([]);
  const [bookedProviderIds, setBookedProviderIds] = useState<number[]>([]);
  const [pickupAlertsPermission, setPickupAlertsPermission] = useState<"unset" | "granted" | "declined">("unset");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.localStorage.getItem("movingon_pickup_alert_permission");
    if (saved === "granted" || saved === "declined") {
      setPickupAlertsPermission(saved);
    }
  }, []);
  const [ordersPlaced, setOrdersPlaced] = useState(false);
  const [copiedItemId, setCopiedItemId] = useState<number | null>(null);
  const [previewItemId, setPreviewItemId] = useState<number | null>(null);
  const [polishedListings, setPolishedListings] = useState<
    Record<number, { title: string; description: string }>
  >({});
  const sessionRestoredRef = useRef(false);

  // Restore auth session, current step, pickup dates, active vs. removed listings, and cached thumbnails on refresh
  useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;
    (async () => {
      try {
        const savedToken = window.localStorage.getItem("movingon_auth_token");
        const savedDemo = window.localStorage.getItem("movingon_demo_mode") === "true";
        const savedEmail = window.localStorage.getItem("movingon_user_email") || "";
        const savedPhone = window.localStorage.getItem("movingon_user_phone") || "";
        const savedStep = window.localStorage.getItem("movingon_portal_step") as Step | null;
        const savedDatesRaw = window.localStorage.getItem("movingon_selected_dates");
        const savedDateTimesRaw = window.localStorage.getItem("movingon_date_times");
        const savedPolishedRaw = window.localStorage.getItem("movingon_polished_listings");

        if (savedEmail) setEmail(savedEmail);
        if (savedPhone) setPhone(savedPhone);
        if (savedDatesRaw) {
          const parsedDates = JSON.parse(savedDatesRaw);
          if (Array.isArray(parsedDates)) {
            setSelectedDates(parsedDates.filter((d): d is string => typeof d === "string"));
          }
        }
        if (savedDateTimesRaw) {
          const parsedTimes = JSON.parse(savedDateTimesRaw);
          if (parsedTimes && typeof parsedTimes === "object") {
            setDateTimes(parsedTimes);
          }
        }
        const savedHourRangesRaw = window.localStorage.getItem("movingon_date_hour_ranges");
        if (savedHourRangesRaw) {
          const parsedRanges = JSON.parse(savedHourRangesRaw);
          if (parsedRanges && typeof parsedRanges === "object") {
            setDateHourRanges(parsedRanges);
          }
        }
        if (savedPolishedRaw) {
          const parsedPolished = JSON.parse(savedPolishedRaw);
          if (parsedPolished && typeof parsedPolished === "object") {
            setPolishedListings(parsedPolished);
          }
        }

        const restoredStep: Step =
          savedStep === "camera" || savedStep === "review" || savedStep === "schedule"
            ? savedStep
            : "camera";

        if (savedDemo && savedToken === "demo-token") {
          setDemoMode(true);
          setToken("demo-token");
          setProperty({
            id: 1,
            name: "1420 Oakwood Ave, Portland, OR",
            address: "1420 Oakwood Ave, Portland, OR",
            owner_id: 1,
            status: "active",
          });
          setProviders([
            { id: 1, name: "Metro Junk & Estate Haulers", service_type: "junk_removal", contact_email: "dispatch@metrohaul.example" },
            { id: 2, name: "ClearHome Eco Removal", service_type: "junk_removal", contact_email: "schedule@clearhome.example" },
          ]);
          const unlistedSet = readUnlistedIds();
          const savedListings = readSavedListings().filter((l) => !unlistedSet.has(l.item_id));
          setListings(savedListings);
          if (savedListings.length > 0) setOrdersPlaced(true);
          setShowCameraModal(restoredStep === "camera");
          setStep(restoredStep);
          return;
        }

        if (savedToken) {
          setToken(savedToken);
          setShowCameraModal(restoredStep === "camera");
          setStep(restoredStep);
          // Immediately restore cached property, items, & published listings so Page 3 shows everything right away on refresh
          const unlistedSetInit = readUnlistedIds();
          unlistedSetInit.forEach((id) => deletedIdsRef.current.add(id));
          try {
            const savedPropRaw = window.localStorage.getItem("movingon_active_property");
            if (savedPropRaw) {
              const parsedProp = JSON.parse(savedPropRaw) as Property;
              if (parsedProp && typeof parsedProp.id === "number") {
                setProperty(parsedProp);
                propertyRef.current = parsedProp;
              }
            }
            const savedRoomRaw = window.localStorage.getItem("movingon_active_room_id");
            if (savedRoomRaw) {
              const parsedRoomId = Number(savedRoomRaw);
              if (Number.isFinite(parsedRoomId) && parsedRoomId > 0) {
                roomIdRef.current = parsedRoomId;
              }
            }
            const savedItemsInit = readSavedItems().filter((it) => !unlistedSetInit.has(it.id));
            if (savedItemsInit.length > 0) {
              setItems(savedItemsInit);
              itemsRef.current = savedItemsInit;
            }
            const savedListingsInit = readSavedListings().filter(
              (l) => !unlistedSetInit.has(l.item_id)
            );
            if (savedListingsInit.length > 0) {
              setListings(savedListingsInit);
              setOrdersPlaced(true);
            }
          } catch {
            // ignore
          }
          try {
            let props = await listProperties(savedToken);
            if (cancelled) return;
            if (props.length === 0) {
              const created = await createProperty(savedToken, "My Home", "Primary Residence");
              if (cancelled) return;
              props = [created];
            }
            const activeProp = props[0] ?? null;
            setProperty(activeProp);
            if (activeProp) {
              const [roomsRaw, existingItems, existingListings, provs] = await Promise.all([
                listRooms(savedToken, activeProp.id),
                listItems(savedToken, activeProp.id),
                listListings(savedToken, activeProp.id),
                listProviders(savedToken),
              ]);
              if (cancelled) return;
              let rooms = roomsRaw;
              if (rooms.length === 0) {
                const defaultRoom = await createRoom(savedToken, activeProp.id, "Home Walkthrough");
                rooms = [defaultRoom];
              }
              cacheActiveRoomId(rooms[0]?.id ?? null);

              const unlistedSet = readUnlistedIds();
              unlistedSet.forEach((id) => deletedIdsRef.current.add(id));
              const cachedImages = readCachedItemImages();
              const localSavedItems = readSavedItems().filter((it) => !unlistedSet.has(it.id));

              const remoteNormalized = existingItems
                .filter((it) => !unlistedSet.has(it.id))
                .map((it) => ({
                  ...it,
                  disposition:
                    it.disposition === "sell" ||
                    it.disposition === "keep" ||
                    it.disposition === "remove" ||
                    it.disposition === "donate"
                      ? it.disposition
                      : "keep",
                  image_url: it.image_url || cachedImages[it.id],
                }));
              const remoteIds = new Set(remoteNormalized.map((it) => it.id));
              // Keep any locally-scanned items not yet in Postgres alongside backend items
              const mergedItems = [
                ...remoteNormalized,
                ...localSavedItems.filter((it) => !remoteIds.has(it.id)),
              ];
              if (mergedItems.length > 0) {
                setItems(mergedItems);
                itemsRef.current = mergedItems;
              }

              // Merge backend published listings + localStorage published listings, excluding any unlisted items
              const combined = [...existingListings, ...readSavedListings()].filter(
                (l) => !unlistedSet.has(l.item_id)
              );
              const seen = new Set<string>();
              const activeListings = combined.filter((l) => {
                const k = `${l.platform}::${l.item_id}`;
                if (seen.has(k)) return false;
                seen.add(k);
                return true;
              });
              setListings(activeListings);
              saveListingsToStorage(activeListings);
              if (activeListings.length > 0) {
                setOrdersPlaced(true);
              }

              setProviders(
                provs.length > 0
                  ? provs
                  : [
                      { id: 1, name: "1-800-GOT-JUNK? Local Crew", service_type: "junk_removal", contact_email: "dispatch@1800gotjunk.local" },
                      { id: 2, name: "Junk King — Local Hauling", service_type: "junk_removal", contact_email: "schedule@junkking.local" },
                      { id: 3, name: "College Hunks Hauling Junk", service_type: "junk_removal", contact_email: "pickup@collegehunks.local" },
                    ]
              );
            }
          } catch (err) {
            if (isAuthExpiredError(err)) {
              handleExpiredSession();
            }
          }
        }
      } catch {
        // ignore storage errors
      } finally {
        sessionRestoredRef.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist pickup dates, time windows, polished listings, marketplaces, auto-donate, and phone locally + to cloud Postgres
  useEffect(() => {
    if (typeof window === "undefined" || !sessionRestoredRef.current) return;
    try {
      window.localStorage.setItem("movingon_selected_dates", JSON.stringify(selectedDates));
      window.localStorage.setItem("movingon_date_times", JSON.stringify(dateTimes));
      window.localStorage.setItem("movingon_date_hour_ranges", JSON.stringify(dateHourRanges));
      window.localStorage.setItem("movingon_polished_listings", JSON.stringify(polishedListings));
    } catch {
      // ignore storage errors
    }
    if (applyingRemoteStateRef.current || !portalStateHydratedRef.current) return;
    const activeTok = tokenRef.current;
    const activeProp = propertyRef.current;
    if (!activeTok || !activeProp || demoMode) return;
    portalStateSavingRef.current = true;
    const timer = window.setTimeout(() => {
      void savePortalState(
        activeTok,
        activeProp.id,
        {
          selectedDates,
          dateTimes,
          dateHourRanges,
          polishedListings,
          connectedMarketplaces,
          autoDonateDays,
          phone,
        },
        portalStateUpdatedAtRef.current
      )
        .then((saved) => {
          if (saved && typeof saved.updated_at === "number") {
            portalStateUpdatedAtRef.current = saved.updated_at;
          }
        })
        .catch(() => {})
        .finally(() => {
          portalStateSavingRef.current = false;
        });
    }, 200);
    return () => {
      window.clearTimeout(timer);
      portalStateSavingRef.current = false;
    };
  }, [selectedDates, dateTimes, dateHourRanges, polishedListings, connectedMarketplaces, autoDonateDays, phone, demoMode]);
  const [polishingListingId, setPolishingListingId] = useState<number | null>(
    null
  );
  const [enhancingPhotoId, setEnhancingPhotoId] = useState<number | null>(null);
  const [originalPhotos, setOriginalPhotos] = useState<Record<number, string>>(
    {}
  );
  const [photoActionError, setPhotoActionError] = useState<string | null>(null);
  const [autoPrepStatus, setAutoPrepStatus] = useState<
    Record<number, "polishing_photo" | "writing_copy" | "ready">
  >({});
  const autoPreparedIdsRef = useRef<Set<number>>(new Set());

  async function removeBackgroundAndComposite(
    imageUrl: string
  ): Promise<string | null> {
    try {
      const { removeBackground } = await import("@imgly/background-removal");
      const srcBlob = await (await fetch(imageUrl)).blob();
      const cutoutBlob = await removeBackground(srcBlob, {
        model: "isnet_fp16",
      });
      const cutoutUrl = URL.createObjectURL(cutoutBlob);

      const result = await new Promise<string | null>((resolve) => {
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(cutoutUrl);
          const w = img.naturalWidth || 800;
          const h = img.naturalHeight || 800;

          // Draw cutout at full res to tightly trim transparent margins & measure subject brightness
          const full = document.createElement("canvas");
          full.width = w;
          full.height = h;
          const fctx = full.getContext("2d", { willReadFrequently: true });
          if (!fctx) {
            resolve(null);
            return;
          }
          fctx.drawImage(img, 0, 0, w, h);
          const imgData = fctx.getImageData(0, 0, w, h);
          const { data } = imgData;

          let minX = w;
          let maxX = 0;
          let minY = h;
          let maxY = 0;
          let lumSum = 0;
          let count = 0;

          // Clean semi-transparent background halo fringe while preserving crisp subject edges
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const i = (y * w + x) * 4;
              let a = data[i + 3];
              if (a < 65) {
                data[i + 3] = 0;
                a = 0;
              } else if (a > 200) {
                data[i + 3] = 255;
                a = 255;
              }
              if (a >= 65) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
                lumSum +=
                  data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
                count++;
              }
            }
          }
          fctx.putImageData(imgData, 0, 0);

          if (count < 100 || maxX <= minX || maxY <= minY) {
            resolve(null);
            return;
          }

          const avgLum = lumSum / count;
          const cropX = Math.max(0, minX - 4);
          const cropY = Math.max(0, minY - 4);
          const cropW = Math.min(w - cropX, maxX - minX + 8);
          const cropH = Math.min(h - cropY, maxY - minY + 8);

          // Composite tightly-isolated subject onto a 1080x1080 contrasting studio backdrop
          const side = 1080;
          const out = document.createElement("canvas");
          out.width = side;
          out.height = side;
          const ctx = out.getContext("2d");
          if (!ctx) {
            resolve(null);
            return;
          }

          const isLightSubject = avgLum >= 150;
          const grad = ctx.createRadialGradient(
            side / 2,
            side * 0.4,
            side * 0.06,
            side / 2,
            side / 2,
            side * 0.74
          );
          if (isLightSubject) {
            // Rich contrasting slate-charcoal studio backdrop for white/light items
            grad.addColorStop(0, "#434D5B");
            grad.addColorStop(1, "#232932");
          } else {
            // Crisp bright studio off-white backdrop for dark/wood/colored items
            grad.addColorStop(0, "#FFFFFF");
            grad.addColorStop(1, "#E9E5DD");
          }
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, side, side);

          // Scale isolated subject to fill 82% of the 1:1 studio frame
          const pad = Math.round(side * 0.09);
          const maxInner = side - pad * 2;
          const scale = Math.min(maxInner / cropW, maxInner / cropH);
          const dw = Math.round(cropW * scale);
          const dh = Math.round(cropH * scale);
          const dx = Math.round((side - dw) / 2);
          const dy = Math.round((side - dh) / 2);

          // Grounded contact shadow ellipse directly beneath the subject
          ctx.save();
          const shadowGrad = ctx.createRadialGradient(
            side / 2,
            dy + dh - 4,
            dw * 0.05,
            side / 2,
            dy + dh - 4,
            dw * 0.48
          );
          shadowGrad.addColorStop(
            0,
            isLightSubject ? "rgba(0,0,0,0.45)" : "rgba(0,0,0,0.22)"
          );
          shadowGrad.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = shadowGrad;
          ctx.beginPath();
          ctx.ellipse(
            side / 2,
            dy + dh - 4,
            dw * 0.46,
            Math.max(14, dh * 0.06),
            0,
            0,
            Math.PI * 2
          );
          ctx.fill();
          ctx.restore();

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.save();
          ctx.shadowColor = isLightSubject
            ? "rgba(0, 0, 0, 0.38)"
            : "rgba(0, 0, 0, 0.18)";
          ctx.shadowBlur = 24;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 12;
          ctx.drawImage(full, cropX, cropY, cropW, cropH, dx, dy, dw, dh);
          ctx.restore();

          resolve(out.toDataURL("image/jpeg", 0.94));
        };
        img.onerror = () => {
          URL.revokeObjectURL(cutoutUrl);
          resolve(null);
        };
        img.src = cutoutUrl;
      });
      return result;
    } catch {
      return null;
    }
  }

  const studioProcessedIdsRef = useRef<Set<number>>(new Set());
  const priceCheckedIdsRef = useRef<Set<number>>(new Set());
  const deletedIdsRef = useRef<Set<number>>(new Set());
  const itemVisualSigRef = useRef<Record<number, Uint8Array>>({});
  const itemCapturedAtRef = useRef<Record<number, number>>({});

  function computeCanvasVisualSig(canvas: HTMLCanvasElement): Uint8Array {
    const sw = 16;
    const sh = 16;
    const tmp = document.createElement("canvas");
    tmp.width = sw;
    tmp.height = sh;
    const tctx = tmp.getContext("2d");
    const sig = new Uint8Array(sw * sh);
    if (!tctx) return sig;
    tctx.drawImage(canvas, 0, 0, sw, sh);
    const { data } = tctx.getImageData(0, 0, sw, sh);
    let mean = 0;
    const raw = new Float32Array(sw * sh);
    for (let i = 0; i < sw * sh; i++) {
      const lum = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
      raw[i] = lum;
      mean += lum;
    }
    mean /= sw * sh;
    // Brightness-normalized signature so moving to a new angle/lighting still matches the same item
    for (let i = 0; i < sw * sh; i++) {
      sig[i] = Math.max(0, Math.min(255, Math.round(raw[i] - mean + 128)));
    }
    return sig;
  }

  function computeCropVisualSig(
    canvas: HTMLCanvasElement,
    box?: number[]
  ): Uint8Array {
    const sw = 16;
    const sh = 16;
    const tmp = document.createElement("canvas");
    tmp.width = sw;
    tmp.height = sh;
    const tctx = tmp.getContext("2d");
    const sig = new Uint8Array(sw * sh);
    if (!tctx) return sig;
    if (Array.isArray(box) && box.length === 4) {
      const [ymin, xmin, ymax, xmax] = box;
      const sx = Math.max(0, Math.round((xmin / 1000) * canvas.width));
      const sy = Math.max(0, Math.round((ymin / 1000) * canvas.height));
      const swSrc = Math.max(1, Math.round(((xmax - xmin) / 1000) * canvas.width));
      const shSrc = Math.max(1, Math.round(((ymax - ymin) / 1000) * canvas.height));
      tctx.drawImage(canvas, sx, sy, swSrc, shSrc, 0, 0, sw, sh);
    } else {
      tctx.drawImage(canvas, 0, 0, sw, sh);
    }
    const { data } = tctx.getImageData(0, 0, sw, sh);
    let mean = 0;
    const raw = new Float32Array(sw * sh);
    for (let i = 0; i < sw * sh; i++) {
      const lum = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
      raw[i] = lum;
      mean += lum;
    }
    mean /= sw * sh;
    // Brightness-normalized signature so moving to a new angle/lighting still matches the same item
    for (let i = 0; i < sw * sh; i++) {
      sig[i] = Math.max(0, Math.min(255, Math.round(raw[i] - mean + 128)));
    }
    return sig;
  }

  function computeBoxIoU(a?: number[], b?: number[]): number {
    if (!Array.isArray(a) || a.length !== 4 || !Array.isArray(b) || b.length !== 4) {
      return 0;
    }
    const y1 = Math.max(a[0], b[0]);
    const x1 = Math.max(a[1], b[1]);
    const y2 = Math.min(a[2], b[2]);
    const x2 = Math.min(a[3], b[3]);
    const inter = Math.max(0, y2 - y1) * Math.max(0, x2 - x1);
    if (inter <= 0) return 0;
    const areaA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
    const areaB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
    const union = areaA + areaB - inter;
    return union > 0 ? inter / union : 0;
  }

  async function verifySubjectColorFidelity(
    originalUrl: string,
    enhancedUrl: string
  ): Promise<boolean> {
    const sampleCenterRgb = (url: string) =>
      new Promise<[number, number, number] | null>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement("canvas");
          c.width = 40;
          c.height = 40;
          const ctx = c.getContext("2d");
          if (!ctx) return resolve(null);
          ctx.drawImage(img, 0, 0, 40, 40);
          // Sample inner 50% (the subject core, away from the replaced background)
          const { data } = ctx.getImageData(10, 10, 20, 20);
          let r = 0, g = 0, b = 0, n = 0;
          for (let i = 0; i < data.length; i += 4) {
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
            n++;
          }
          resolve(n > 0 ? [r / n, g / n, b / n] : null);
        };
        img.onerror = () => resolve(null);
        img.src = url;
      });
    const [origRgb, enhRgb] = await Promise.all([
      sampleCenterRgb(originalUrl),
      sampleCenterRgb(enhancedUrl),
    ]);
    if (!origRgb || !enhRgb) return true;
    const diff =
      (Math.abs(origRgb[0] - enhRgb[0]) +
        Math.abs(origRgb[1] - enhRgb[1]) +
        Math.abs(origRgb[2] - enhRgb[2])) /
      3;
    // Reject hallucinated recolor/redesigns if center subject color shifted drastically
    return diff <= 62;
  }

  async function ensureStudioBackdrop(item: InventoryItem): Promise<string | undefined> {
    if (!item.image_url || deletedIdsRef.current.has(item.id)) return item.image_url;
    if (studioProcessedIdsRef.current.has(item.id)) return item.image_url;
    studioProcessedIdsRef.current.add(item.id);

    setAutoPrepStatus((prev) => ({ ...prev, [item.id]: "polishing_photo" }));
    try {
      const res = await fetch("/api/enhance-photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: item.image_url,
          itemName: item.name,
        }),
      });
      if (deletedIdsRef.current.has(item.id)) return undefined;
      if (res.ok) {
        const data = (await res.json()) as {
          imageBase64?: string;
          skipped?: boolean;
        };
        if (!data.skipped && data.imageBase64) {
          setOriginalPhotos((prev) =>
            prev[item.id] ? prev : { ...prev, [item.id]: item.image_url! }
          );
          setItems((prev) => {
            const updated = prev.map((it) =>
              it.id === item.id ? { ...it, image_url: data.imageBase64 } : it
            );
            itemsRef.current = updated;
            return updated;
          });
          // Compress studio photo (~35KB JPEG) and mark notes="studio_done" in Postgres so it is NEVER re-edited
          if (tokenRef.current && propertyRef.current) {
            const tok = tokenRef.current;
            const pid = propertyRef.current.id;
            void compressForDbSync(data.imageBase64).then((compact) => {
              if (!compact) return;
              return updateInventoryItem(tok, pid, item.id, {
                image_url: compact,
                notes: "studio_done",
              }).catch(() => {});
            });
          }
          setAutoPrepStatus((prev) => ({ ...prev, [item.id]: "ready" }));
          return data.imageBase64;
        }
      }
    } catch {
      // Keep clean original photo on network error instead of mangling it on-device
    }
    setAutoPrepStatus((prev) => ({ ...prev, [item.id]: "ready" }));
    return item.image_url;
  }

  // Run Cloud Gemini Studio AI + Live Google Search Price Verification in parallel on Step 2
  useEffect(() => {
    if (step !== "review") return;
    let cancelled = false;
    const queue = items.filter((i) => {
      if (!i.image_url || deletedIdsRef.current.has(i.id)) return false;
      const alreadyStudio =
        studioProcessedIdsRef.current.has(i.id) ||
        Boolean(i.notes?.includes("studio_done"));
      if (alreadyStudio) {
        studioProcessedIdsRef.current.add(i.id);
      }
      return !alreadyStudio || !priceCheckedIdsRef.current.has(i.id);
    });
    if (queue.length === 0) return;

    let cursor = 0;
    const workerCount = Math.min(3, queue.length);
    async function runWorker() {
      while (!cancelled && cursor < queue.length) {
        const next = queue[cursor++];
        if (!next || deletedIdsRef.current.has(next.id)) continue;
        const tasks: Promise<unknown>[] = [];
        if (!studioProcessedIdsRef.current.has(next.id)) {
          tasks.push(ensureStudioBackdrop(next));
        }
        if (!priceCheckedIdsRef.current.has(next.id)) {
          priceCheckedIdsRef.current.add(next.id);
          tasks.push(handleVerifyPrice(next));
        }
        await Promise.all(tasks);
      }
    }
    void Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, items.length]);

  async function autoPrepareSellItem(item: InventoryItem) {
    let bestImage = item.image_url;

    // 1. Automatically separate subject & replace background with contrasting studio color ($0 on-device AI)
    if (bestImage && !studioProcessedIdsRef.current.has(item.id)) {
      bestImage = await ensureStudioBackdrop(item);
    }

    // 2. Automatically generate scroll-stopping Marketplace title & description
    setAutoPrepStatus((prev) => ({ ...prev, [item.id]: "writing_copy" }));
    const fairPrice = roundToNearest5(item.estimated_value ?? 100);
    await handlePolishListing(
      { ...item, image_url: bestImage },
      fairPrice
    );

    setAutoPrepStatus((prev) => ({ ...prev, [item.id]: "ready" }));
  }

  useEffect(() => {
    if (step !== "schedule") return;
    const toPrepare = items.filter(
      (i) => i.disposition === "sell" && !autoPreparedIdsRef.current.has(i.id)
    );
    if (toPrepare.length === 0) return;

    toPrepare.forEach((i) => autoPreparedIdsRef.current.add(i.id));
    (async () => {
      for (const item of toPrepare) {
        await autoPrepareSellItem(item);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, items]);

  function handleStudioBlurPhoto(item: InventoryItem) {
    if (!item.image_url) return;
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || 800;
      const h = img.naturalHeight || 800;

      // 1. Blurred background layer
      const out = document.createElement("canvas");
      out.width = w;
      out.height = h;
      const ctx = out.getContext("2d");
      if (!ctx) return;

      ctx.filter = "blur(10px) brightness(1.04) saturate(0.92)";
      ctx.drawImage(img, 0, 0, w, h);
      ctx.filter = "none";

      // 2. Sharp foreground subject with soft radial feather mask
      const fg = document.createElement("canvas");
      fg.width = w;
      fg.height = h;
      const fctx = fg.getContext("2d");
      if (!fctx) return;
      fctx.filter = "brightness(1.03) contrast(1.05)";
      fctx.drawImage(img, 0, 0, w, h);
      fctx.filter = "none";
      fctx.globalCompositeOperation = "destination-in";
      const grad = fctx.createRadialGradient(
        w / 2,
        h / 2,
        Math.min(w, h) * 0.28,
        w / 2,
        h / 2,
        Math.min(w, h) * 0.52
      );
      grad.addColorStop(0, "rgba(0,0,0,1)");
      grad.addColorStop(0.75, "rgba(0,0,0,0.92)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      fctx.fillStyle = grad;
      fctx.fillRect(0, 0, w, h);

      ctx.drawImage(fg, 0, 0);
      const blurredUrl = out.toDataURL("image/jpeg", 0.9);

      setOriginalPhotos((prev) =>
        prev[item.id] ? prev : { ...prev, [item.id]: item.image_url! }
      );
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, image_url: blurredUrl } : it
        )
      );
    };
    img.src = item.image_url;
  }

  async function handleAiStudioEnhance(item: InventoryItem) {
    if (!item.image_url) return;
    setEnhancingPhotoId(item.id);
    setPhotoActionError(null);
    try {
      const res = await fetch("/api/enhance-photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: item.image_url,
          itemName: item.name,
        }),
      });
      const data = (await res.json()) as {
        imageBase64?: string;
        error?: string;
      };
      if (!res.ok || !data.imageBase64) {
        setPhotoActionError(data.error || "AI Studio enhance failed");
        return;
      }
      setOriginalPhotos((prev) =>
        prev[item.id] ? prev : { ...prev, [item.id]: item.image_url! }
      );
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, image_url: data.imageBase64! } : it
        )
      );
    } catch (err) {
      setPhotoActionError(
        err instanceof Error ? err.message : "AI Studio enhance failed"
      );
    } finally {
      setEnhancingPhotoId(null);
    }
  }

  async function handlePolishListing(item: InventoryItem, fairPrice: number) {
    setPolishingListingId(item.id);
    try {
      const res = await fetch("/api/marketplace-listing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemName: item.name,
          category: item.category,
          condition: item.condition,
          price: fairPrice,
          imageBase64: item.image_url,
          verifiedBrand: priceNotes[item.id]?.verifiedBrand ?? null,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          title?: string;
          description?: string;
        };
        if (data.description || data.title) {
          const baseName = (item.name || "").trim();
          setPolishedListings((prev) => ({
            ...prev,
            [item.id]: {
              title: baseName,
              description: data.description || `${baseName} — ${item.condition} condition`,
            },
          }));
        }
      }
    } finally {
      setPolishingListingId(null);
    }
  }
  const [chatItemId, setChatItemId] = useState<number | null>(null);
  const [buyerInput, setBuyerInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatMessages, setChatMessages] = useState<
    Array<{ role: "buyer" | "seller"; text: string }>
  >([]);
  const [confirmedPickupDate, setConfirmedPickupDate] = useState<string | null>(
    null
  );
  const [confirmedPickups, setConfirmedPickups] = useState<
    Array<{ id: string; itemName: string; confirmedDate: string; price?: number | null; buyerMessage: string }>
  >([]);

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
      const resolvedDateTimes: Record<string, string> = {};
      for (const d of selectedDates) {
        const hr = dateHourRanges[d];
        if (hr) {
          resolvedDateTimes[d] = `${formatHourLabel(hr.start)}–${formatHourLabel(hr.end)}`;
        } else if (dateTimes[d]) {
          resolvedDateTimes[d] = dateTimes[d];
        } else {
          resolvedDateTimes[d] = "10am–5pm";
        }
      }

      const res = await fetch("/api/marketplace-reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemName: activeItem.name,
          condition: activeItem.condition,
          price: roundToNearest5(activeItem.estimated_value ?? 100),
          selectedDates,
          dateTimes: resolvedDateTimes,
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
        const confDate = data.confirmedDate || selectedDates[0] || "Confirmed";
        setConfirmedPickupDate(confDate);
        setConfirmedPickups((prev) => [
          {
            id: `${activeItem.id}-${Date.now()}`,
            itemName: activeItem.name,
            confirmedDate: confDate,
            price: activeItem.estimated_value,
            buyerMessage: customText || buyerInput || "",
          },
          ...prev,
        ]);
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
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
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

  function polishAndSquareFrame(
    source: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number
  ): string {
    const side = Math.min(1080, Math.max(sw, sh));
    const pad = Math.round(side * 0.04);
    const innerMax = side - pad * 2;
    const scale = Math.min(innerMax / sw, innerMax / sh);
    const dw = Math.round(sw * scale);
    const dh = Math.round(sh * scale);
    const dx = Math.round((side - dw) / 2);
    const dy = Math.round((side - dh) / 2);

    const out = document.createElement("canvas");
    out.width = side;
    out.height = side;
    const ctx = out.getContext("2d");
    if (!ctx) return "";

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#f7f7f5";
    ctx.fillRect(0, 0, side, side);
    ctx.filter = "brightness(1.05) contrast(1.08) saturate(1.07)";
    ctx.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
    ctx.filter = "none";
    return out.toDataURL("image/jpeg", 0.94);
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
      return (
        polishAndSquareFrame(
          sourceCanvas,
          0,
          0,
          sourceCanvas.width,
          sourceCanvas.height
        ) || sourceCanvas.toDataURL("image/jpeg", 0.85)
      );
    }
    const [ymin, xmin, ymax, xmax] = box;
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    const padX = (xmax - xmin) * 0.22;
    const padY = (ymax - ymin) * 0.22;
    const sx = Math.max(0, Math.round(((xmin - padX) / 1000) * w));
    const sy = Math.max(0, Math.round(((ymin - padY) / 1000) * h));
    const ex = Math.min(w, Math.round(((xmax + padX) / 1000) * w));
    const ey = Math.min(h, Math.round(((ymax + padY) / 1000) * h));
    const cw = Math.max(32, ex - sx);
    const ch = Math.max(32, ey - sy);

    return (
      polishAndSquareFrame(sourceCanvas, sx, sy, cw, ch) ||
      sourceCanvas.toDataURL("image/jpeg", 0.85)
    );
  }

  const [priceCheckLoadingId, setPriceCheckLoadingId] = useState<number | null>(null);
  const [priceNotes, setPriceNotes] = useState<
    Record<
      number,
      { range?: string; note?: string; collectible?: boolean; verifiedBrand?: string | null }
    >
  >({});

  // On hard browser refresh while signed out, return to the main Get Started landing page
  useEffect(() => {
    if (typeof window === "undefined") return;
    const navEntries = window.performance?.getEntriesByType?.("navigation") as
      | PerformanceNavigationTiming[]
      | undefined;
    if (navEntries?.[0]?.type === "reload" && !token) {
      window.location.replace("/");
    }
  }, [token]);

  // Clear stale auth/form errors and force exact top-of-page scroll (y = 0) on mount and every step change
  useEffect(() => {
    setError(null);
    if (typeof window === "undefined") return;
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
    const scrollTop = () => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };
    scrollTop();
    const raf = window.requestAnimationFrame(scrollTop);
    const t = window.setTimeout(scrollTop, 60);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [step, token]);

  function handleDeleteItem(itemId: number) {
    deletedIdsRef.current.add(itemId);
    setItems((prev) => {
      const next = prev.filter((it) => it.id !== itemId);
      itemsRef.current = next;
      return next;
    });
    if (tokenRef.current && propertyRef.current) {
      void deleteInventoryItem(
        tokenRef.current,
        propertyRef.current.id,
        itemId
      ).catch(() => {});
    }
  }

  async function handleVerifyPrice(item: InventoryItem) {
    const srcImage = originalPhotos[item.id] || item.image_url;
    if (!srcImage) return;
    setPriceCheckLoadingId(item.id);
    try {
      const res = await fetch("/api/price-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: srcImage,
          itemName: item.name,
          category: item.category || "General",
          condition: item.condition || "good",
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        estimated_value?: number;
        price_range?: string;
        note?: string;
        is_collectible?: boolean;
        verified_brand?: string | null;
        refined_name?: string;
      };
      if (typeof data.estimated_value === "number" && data.estimated_value > 0) {
        setItems((prev) => {
          const next = prev.map((it) =>
            it.id === item.id
              ? {
                  ...it,
                  estimated_value: data.estimated_value!,
                  name: data.refined_name || it.name,
                }
              : it
          );
          itemsRef.current = next;
          return next;
        });
        if (tokenRef.current && propertyRef.current) {
          void updateInventoryItem(
            tokenRef.current,
            propertyRef.current.id,
            item.id,
            {
              estimated_value: data.estimated_value,
              name: data.refined_name || item.name,
            }
          ).catch(() => {});
        }
      }
      setPriceNotes((prev) => ({
        ...prev,
        [item.id]: {
          range: data.price_range,
          note: data.note,
          collectible: data.is_collectible,
          verifiedBrand: data.verified_brand ?? null,
        },
      }));
    } catch {
      // ignore network error
    } finally {
      setPriceCheckLoadingId(null);
    }
  }

  function handleUpdateItemName(itemId: number, rawName: string) {
    setItems((prev) => {
      const next = prev.map((it) =>
        it.id === itemId ? { ...it, name: rawName } : it
      );
      itemsRef.current = next;
      return next;
    });
    setPolishedListings((prev) =>
      prev[itemId] ? { ...prev, [itemId]: { ...prev[itemId], title: rawName } } : prev
    );
    if (tokenRef.current && propertyRef.current && itemId < 1000000000 && !demoMode) {
      pendingItemEditsRef.current[itemId] = {
        ...pendingItemEditsRef.current[itemId],
        name: rawName,
      };
      const key = `name:${itemId}`;
      if (itemEditTimersRef.current[key]) {
        window.clearTimeout(itemEditTimersRef.current[key]);
      }
      const tok = tokenRef.current;
      const pid = propertyRef.current.id;
      itemEditTimersRef.current[key] = window.setTimeout(() => {
        void updateInventoryItem(tok, pid, itemId, { name: rawName })
          .catch(() => {})
          .finally(() => {
            if (pendingItemEditsRef.current[itemId]?.name === rawName) {
              delete pendingItemEditsRef.current[itemId].name;
              if (
                pendingItemEditsRef.current[itemId].name === undefined &&
                pendingItemEditsRef.current[itemId].estimated_value === undefined
              ) {
                delete pendingItemEditsRef.current[itemId];
              }
            }
          });
      }, 350);
    }
  }

  function handleUpdateItemPrice(itemId: number, raw: string) {
    const parsed = Math.max(0, Math.round(Number(raw.replace(/[^0-9.]/g, "")) || 0));
    setItems((prev) => {
      const next = prev.map((it) =>
        it.id === itemId ? { ...it, estimated_value: parsed } : it
      );
      itemsRef.current = next;
      return next;
    });
    if (tokenRef.current && propertyRef.current && itemId < 1000000000 && !demoMode) {
      pendingItemEditsRef.current[itemId] = {
        ...pendingItemEditsRef.current[itemId],
        estimated_value: parsed,
      };
      const key = `price:${itemId}`;
      if (itemEditTimersRef.current[key]) {
        window.clearTimeout(itemEditTimersRef.current[key]);
      }
      const tok = tokenRef.current;
      const pid = propertyRef.current.id;
      itemEditTimersRef.current[key] = window.setTimeout(() => {
        void updateInventoryItem(tok, pid, itemId, { estimated_value: parsed })
          .catch(() => {})
          .finally(() => {
            if (pendingItemEditsRef.current[itemId]?.estimated_value === parsed) {
              delete pendingItemEditsRef.current[itemId].estimated_value;
              if (
                pendingItemEditsRef.current[itemId].name === undefined &&
                pendingItemEditsRef.current[itemId].estimated_value === undefined
              ) {
                delete pendingItemEditsRef.current[itemId];
              }
            }
          });
      }, 350);
    }
  }

  function handleDownloadDispositionPdf(kind: "keep" | "remove" | "donate" | "sell") {
    const isKeep = kind === "keep";
    const isDonate = kind === "donate";
    const isSell = kind === "sell";
    const list = items.filter((i) => i.disposition === kind);
    const title = isDonate
      ? "Harbor Light Project — Tax-Deductible Donation Receipt"
      : isKeep
        ? "Keep Items List"
        : isSell
          ? "Sell Items List"
          : "Junk Pickup Items List";
    const emptyMsg = isDonate
      ? "No items marked for Donate."
      : isKeep
        ? "No items marked as Keep."
        : isSell
          ? "No items marked for Sell."
          : "No items marked for Junk Pickup.";
    const totalValue = list.reduce(
      (sum, i) => sum + (Number(i.estimated_value) || 0) * (i.quantity ?? 1),
      0
    );
    const today = new Date().toLocaleDateString();
    const escapeHtml = (s: string) =>
      s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const showPriceCol = isDonate || isSell;
    const rowsHtml =
      list.length === 0
        ? `<p style="color:#666;font-size:13px;">${emptyMsg}</p>`
        : `<table><thead><tr><th style="width:68px;">Photo</th><th>Item</th><th>Category</th><th>Condition</th>${
            showPriceCol ? `<th style="text-align:right;">${isSell ? "Price" : "Est. Value"}</th>` : ""
          }</tr></thead><tbody>${list
            .map((i) => {
              const qtyLabel = (i.quantity ?? 1) > 1 ? ` <span class="qty">×${i.quantity}</span>` : "";
              const photoHtml = i.image_url
                ? `<img src="${i.image_url}" alt="${escapeHtml(i.name)}" class="thumb" />`
                : `<div class="thumb-empty">No photo</div>`;
              const val = Math.max(5, Math.round((Number(i.estimated_value) || 0) / 5) * 5);
              return `<tr>
                <td>${photoHtml}</td>
                <td><strong>${escapeHtml(i.name)}</strong>${qtyLabel}</td>
                <td>${escapeHtml(i.category || "General")}</td>
                <td>${escapeHtml(i.condition)}</td>
                ${showPriceCol ? `<td style="text-align:right;font-weight:600;">$${val}</td>` : ""}
              </tr>`;
            })
            .join("")}</tbody></table>${
            showPriceCol
              ? `<div class="summary-bar"><span>${
                  isDonate ? "Total Estimated Fair Market Value" : "Total Listed Value"
                }</span><strong>$${totalValue}</strong></div>${
                  isDonate
                    ? `<p style="color:#555;font-size:12px;margin-top:8px;">Nonprofit Recipient: Harbor Light Project · 501(c)(3) Estate Donation</p>`
                    : ""
                }`
              : ""
          }`;

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>MovingOn — ${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111; padding: 32px; max-width: 820px; margin: 0 auto; background: #fff; }
    .header { border-bottom: 2px solid #111; padding-bottom: 12px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
    h1 { font-size: 20px; margin: 0 0 4px; letter-spacing: -0.01em; }
    .meta { color: #555; font-size: 12.5px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 13px; }
    tr { page-break-inside: avoid; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #e5e7eb; vertical-align: middle; }
    th { color: #4b5563; font-weight: 600; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; background: #f9fafb; }
    .thumb { width: 56px; height: 56px; object-fit: cover; border-radius: 8px; border: 1px solid #e5e7eb; display: block; }
    .thumb-empty { width: 56px; height: 56px; border-radius: 8px; background: #f3f4f6; color: #9ca3af; font-size: 10px; display: flex; align-items: center; justify-content: center; text-align: center; }
    .qty { display: inline-block; margin-left: 4px; padding: 1px 6px; border-radius: 999px; background: #f3f4f6; font-size: 11px; font-weight: 600; color: #374151; }
    .summary-bar { display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; font-size: 14px; }
    @media print { body { padding: 12px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>MovingOn — ${escapeHtml(title)}</h1>
      <div class="meta">${escapeHtml(property?.address || "My Property")}</div>
    </div>
    <div class="meta">${list.length} item${list.length === 1 ? "" : "s"} &middot; ${escapeHtml(today)}</div>
  </div>
  ${rowsHtml}
</body>
</html>`;

    const win = window.open("", "_blank");
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  }

  function captureRetakeFromCamera() {
    if (retakeItemId === null) return;
    const video = videoRef.current;
    if (!video?.srcObject || video.videoWidth === 0) return;
    const c = document.createElement("canvas");
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL("image/jpeg", 0.9);
    const targetId = retakeItemId;
    studioProcessedIdsRef.current.delete(targetId);
    setOriginalPhotos((prev) => ({ ...prev, [targetId]: dataUrl }));
    setItems((prev) => {
      const next = prev.map((it) =>
        it.id === targetId ? { ...it, image_url: dataUrl } : it
      );
      itemsRef.current = next;
      return next;
    });
    if (tokenRef.current && propertyRef.current && targetId < 1000000000) {
      const tok = tokenRef.current;
      const pid = propertyRef.current.id;
      void compressForDbSync(dataUrl).then((compact) => {
        if (!compact) return;
        return updateInventoryItem(tok, pid, targetId, {
          image_url: compact,
          notes: "",
        }).catch(() => {});
      });
    }
    setRetakeItemId(null);
    stopCamera();
    goToStep("review");
  }

  function handleRetakeItemPhoto(itemId: number, file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const polished = polishAndSquareFrame(
          img,
          0,
          0,
          img.naturalWidth,
          img.naturalHeight
        );
        if (polished) {
          autoPreparedIdsRef.current.delete(itemId);
          setOriginalPhotos((prev) => {
            const next = { ...prev };
            delete next[itemId];
            return next;
          });
          setItems((prev) =>
            prev.map((it) =>
              it.id === itemId ? { ...it, image_url: polished } : it
            )
          );
        }
      };
      if (typeof reader.result === "string") {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  }

  function computeSharpnessScore(canvas: HTMLCanvasElement): number {
    const sw = 160;
    const sh = Math.max(90, Math.round((canvas.height / canvas.width) * sw));
    const tmp = document.createElement("canvas");
    tmp.width = sw;
    tmp.height = sh;
    const tctx = tmp.getContext("2d");
    if (!tctx) return 0;
    tctx.drawImage(canvas, 0, 0, sw, sh);
    const { data } = tctx.getImageData(0, 0, sw, sh);
    let sum = 0;
    let count = 0;
    for (let y = 1; y < sh - 1; y++) {
      for (let x = 1; x < sw - 1; x++) {
        const idx = (y * sw + x) * 4;
        const c = data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
        const l = data[idx - 4] * 0.299 + data[idx - 3] * 0.587 + data[idx - 2] * 0.114;
        const r = data[idx + 4] * 0.299 + data[idx + 5] * 0.587 + data[idx + 6] * 0.114;
        const u = data[idx - sw * 4] * 0.299 + data[idx - sw * 4 + 1] * 0.587 + data[idx - sw * 4 + 2] * 0.114;
        const d = data[idx + sw * 4] * 0.299 + data[idx + sw * 4 + 1] * 0.587 + data[idx + sw * 4 + 2] * 0.114;
        const lap = Math.abs(4 * c - l - r - u - d);
        sum += lap;
        count++;
      }
    }
    return count > 0 ? sum / count : 0;
  }

  async function captureSharpestHiResCanvas(
    video: HTMLVideoElement
  ): Promise<{ canvas: HTMLCanvasElement; sharpness: number } | null> {
    let bestCanvas: HTMLCanvasElement | null = null;
    let bestScore = -1;
    for (let i = 0; i < 3; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, 35));
      if (!video.srcObject || video.videoWidth === 0) break;
      const c = document.createElement("canvas");
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      const ctx = c.getContext("2d");
      if (!ctx) continue;
      ctx.drawImage(video, 0, 0, c.width, c.height);
      const score = computeSharpnessScore(c);
      if (score > bestScore) {
        bestScore = score;
        bestCanvas = c;
      }
    }
    return bestCanvas ? { canvas: bestCanvas, sharpness: bestScore } : null;
  }

  // Monitor camera readiness and clear expired confirmed green boxes
  useEffect(() => {
    if (step !== "camera" || !cameraActive) {
      setCameraReady(false);
      setScanPhase("preparing");
      setScanBoxes([]);
      return;
    }
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const ready = Boolean(video?.srcObject && video.videoWidth > 0);
      setCameraReady(ready);
      if (ready) {
        setScanPhase((prev) => (prev === "preparing" ? "ready" : prev));
      }
      if (Date.now() > confirmedUntilRef.current) {
        setScanBoxes((prev) => (prev.length > 0 ? [] : prev));
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [step, cameraActive]);

  function computeFrameSignature(canvas: HTMLCanvasElement): Uint8Array {
    const sw = 32;
    const sh = 24;
    const tmp = document.createElement("canvas");
    tmp.width = sw;
    tmp.height = sh;
    const tctx = tmp.getContext("2d");
    const sig = new Uint8Array(sw * sh);
    if (!tctx) return sig;
    tctx.drawImage(canvas, 0, 0, sw, sh);
    const { data } = tctx.getImageData(0, 0, sw, sh);
    let mean = 0;
    const raw = new Float32Array(sw * sh);
    for (let i = 0; i < sw * sh; i++) {
      const lum = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
      raw[i] = lum;
      mean += lum;
    }
    mean /= sw * sh;
    // Brightness-normalized signature so moving to a new angle/lighting still matches the same item
    for (let i = 0; i < sw * sh; i++) {
      sig[i] = Math.max(0, Math.min(255, Math.round(raw[i] - mean + 128)));
    }
    return sig;
  }

  function hasSceneChanged(nextSig: Uint8Array): boolean {
    const prevSig = lastScannedSigRef.current;
    if (!prevSig || prevSig.length !== nextSig.length) return true;
    // Allow a periodic refresh every 3s even if mostly still
    if (Date.now() - lastScanTimeRef.current > 3000) return true;
    let diffSum = 0;
    for (let i = 0; i < nextSig.length; i++) {
      diffSum += Math.abs(nextSig[i] - prevSig[i]);
    }
    return diffSum / nextSig.length >= 3.5;
  }

  const MAX_CONCURRENT_SCANS = 2;

  function updateQueuedCount() {
    const total = frameQueueRef.current.length + activeWorkersRef.current;
    setQueuedCount(total);
    if (total === 0) {
      setScanPhase((prev) => (prev === "identifying" ? "ready" : prev));
    }
  }

  function captureAndEnqueueFrame(isManual = false) {
    const video = videoRef.current;
    if (!video?.srcObject || video.videoWidth === 0) return;

    const hiResCanvas = document.createElement("canvas");
    hiResCanvas.width = video.videoWidth;
    hiResCanvas.height = video.videoHeight;
    const hiCtx = hiResCanvas.getContext("2d");
    if (!hiCtx) return;
    hiCtx.drawImage(video, 0, 0, hiResCanvas.width, hiResCanvas.height);

    const sharpness = computeSharpnessScore(hiResCanvas);
    if (!isManual && sharpness < 1.8) {
      setScanPhase("blurry");
      setScanStatus("Hold steady");
      return;
    }

    const aiCanvas = document.createElement("canvas");
    const scale = Math.min(1, 384 / hiResCanvas.width);
    aiCanvas.width = Math.round(hiResCanvas.width * scale);
    aiCanvas.height = Math.round(hiResCanvas.height * scale);
    const aiCtx = aiCanvas.getContext("2d");
    if (!aiCtx) return;
    aiCtx.drawImage(hiResCanvas, 0, 0, aiCanvas.width, aiCanvas.height);
    const aiImageBase64 = aiCanvas.toDataURL("image/jpeg", 0.55);

    // Latest-first ring buffer: if busy, drop the oldest stale frame so we always analyze what's in view now
    if (frameQueueRef.current.length >= 4) {
      frameQueueRef.current.shift();
    }
    frameQueueRef.current.push({ hiResCanvas, aiImageBase64, sharpness });
    setScanPhase("identifying");
    updateQueuedCount();
    pumpScanQueue();
  }

  function pumpScanQueue() {
    while (
      activeWorkersRef.current < MAX_CONCURRENT_SCANS &&
      frameQueueRef.current.length > 0
    ) {
      const job = frameQueueRef.current.shift();
      if (!job) break;
      activeWorkersRef.current += 1;
      updateQueuedCount();
      void processQueuedFrame(job).finally(() => {
        activeWorkersRef.current -= 1;
        updateQueuedCount();
        pumpScanQueue();
      });
    }
  }

  function normalizeItemTokens(name: string): string[] {
    const synonyms: Record<string, string> = {
      couch: "sofa",
      loveseat: "sofa",
      sectional: "sofa",
      television: "tv",
      armchair: "chair",
      recliner: "chair",
      stool: "chair",
      nightstand: "table",
      endtable: "table",
      sidetable: "table",
      bookcase: "bookshelf",
      shelf: "bookshelf",
      cupboard: "cabinet",
      credenza: "cabinet",
      sideboard: "cabinet",
      chest: "dresser",
      bureau: "dresser",
      carpet: "rug",
      earbuds: "headphones",
      headset: "headphones",
      laptop: "computer",
      notebook: "computer",
    };
    const stopWords = new Set([
      "a", "an", "the", "of", "with", "and", "in", "on", "for", "set", "pair",
      "modern", "vintage", "classic", "mid", "century", "minimalist", "sleek",
      "rustic", "contemporary", "antique", "small", "medium", "large", "tall",
      "short", "mini", "portable", "compact", "round", "square", "rectangular",
      "oval", "wooden", "wood", "oak", "walnut", "pine", "metal", "steel",
      "iron", "brass", "chrome", "plastic", "glass", "leather", "fabric",
      "velvet", "ceramic", "porcelain", "stone", "marble", "black", "white",
      "brown", "gray", "grey", "beige", "tan", "cream", "ivory", "silver",
      "gold", "blue", "red", "green", "yellow", "dark", "light", "clear",
      "painted", "stained", "upholstered", "framed", "decorative", "throw",
      "accent", "corner", "wall", "standing", "floating", "electric",
      "wireless", "smart", "digital", "stainless", "padded", "folding",
    ]);
    return name
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 1 && !stopWords.has(t))
      .map((t) => {
        const singular = t.endsWith("s") && t.length > 3 ? t.slice(0, -1) : t;
        return synonyms[singular] || singular;
      });
  }

  function findMatchingItemIndex(
    list: InventoryItem[],
    detectedName: string,
    detectedCategory?: string | null
  ): number {
    const exactKey = detectedName.trim().toLowerCase();
    const exactIdx = list.findIndex((p) => p.name.trim().toLowerCase() === exactKey);
    if (exactIdx !== -1) return exactIdx;

    const detTokens = normalizeItemTokens(detectedName);
    if (detTokens.length === 0) return -1;
    const detSet = new Set(detTokens);
    const detNorm = [...detSet].sort().join(" ");

    for (let i = 0; i < list.length; i++) {
      const existing = list[i];
      const exTokens = normalizeItemTokens(existing.name);
      if (exTokens.length === 0) continue;
      const exSet = new Set(exTokens);
      const exNorm = [...exSet].sort().join(" ");

      // Exact normalized match (e.g. "Black Office Chair" === "Modern Office Chair")
      if (detNorm === exNorm) {
        return i;
      }
      // Subset containment in same category (require >= 2 tokens so generic 1-word items like "Light" don't swallow distinct "Vintage Studio Light")
      const overlap = [...exSet].filter((t) => detSet.has(t)).length;
      const minLen = Math.min(detSet.size, exSet.size);
      const detCat = (detectedCategory || "").trim().toLowerCase();
      const exCat = (existing.category || "").trim().toLowerCase();
      if (minLen >= 2 && overlap === minLen && (!detCat || !exCat || detCat === exCat)) {
        return i;
      }
      // Time-window same-object merge: if same head noun in same category within 10s, it's the same physical item from a parallel worker
      const detHead = detTokens[detTokens.length - 1];
      const exHead = exTokens[exTokens.length - 1];
      const capturedAt = itemCapturedAtRef.current[existing.id] ?? 0;
      if (
        detHead === exHead &&
        (!detCat || !exCat || detCat === exCat) &&
        Date.now() - capturedAt < 10_000
      ) {
        return i;
      }
      // High Jaccard similarity (>= 0.67)
      const union = new Set([...detSet, ...exSet]).size;
      if (union > 0 && overlap / union >= 0.67) {
        return i;
      }
    }
    return -1;
  }

  async function processQueuedFrame(job: {
    hiResCanvas: HTMLCanvasElement;
    aiImageBase64: string;
    sharpness: number;
  }) {
    const { hiResCanvas: canvas, aiImageBase64: imageBase64, sharpness } = job;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch("/api/identify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64,
          existingNames: itemsRef.current.map((i) => i.name),
        }),
      });
      window.clearTimeout(timeoutId);
      const data = (await res.json()) as {
        items?: Array<
          Omit<InventoryItem, "id" | "property_id" | "room_id"> & {
            box_2d?: number[];
            quantity?: number;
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
        setScanPhase("ready");
        setScanStatus("Point at an item");
        return;
      }

      let addedCount = 0;
      let upgradedCount = 0;
      const confirmedBoxes: Array<{
        id: string;
        label: string;
        box: [number, number, number, number];
        confirmed: boolean;
      }> = [];

      const nextItems = [...itemsRef.current];
      // Suppress overlapping detections within the same frame (e.g. Laptop + Coffee Table on the same crop)
      const sortedFound = [...found].sort(
        (a, b) => (b.confidence_score ?? 0.8) - (a.confidence_score ?? 0.8)
      );
      const acceptedBoxesInFrame: number[][] = [];

      for (const detected of sortedFound) {
        if (!detected?.name) continue;
        // Strictly block built-in house fixtures & architectural elements (never sellable movable items)
        if (
          /\b(kitchen\s+cabinet|bathroom\s+cabinet|wall\s+cabinet|cabinets|cabinetry|ceiling\s+fan|ceiling|floor|flooring|hardwood|countertop|backsplash|baseboard|door|window|blinds|sink|faucet|toilet|bathtub|shower|outlet|light\s+switch|thermostat|vent|stairs|banister|drywall|wall)\b/i.test(
            detected.name
          )
        ) {
          continue;
        }
        if (Array.isArray(detected.box_2d) && detected.box_2d.length === 4) {
          const overlapsSameFrame = acceptedBoxesInFrame.some(
            (prevBox) => computeBoxIoU(prevBox, detected.box_2d) >= 0.45
          );
          if (overlapsSameFrame) {
            continue;
          }
          acceptedBoxesInFrame.push(detected.box_2d);
        }
        let areaRatio = 0.25;
        let validBox: [number, number, number, number] = smoothTrackBoxRef.current;
        let edgePenalty = 1.0;
        let centerBonus = 1.0;
        if (Array.isArray(detected.box_2d) && detected.box_2d.length === 4) {
          const [ymin, xmin, ymax, xmax] = detected.box_2d;
          const bw = xmax - xmin;
          const bh = ymax - ymin;
          areaRatio = (bw * bh) / 1_000_000;
          // Allow small, medium, and large items; only skip tiny 1-2% noise
          if (bw < 30 || bh < 30 || areaRatio < 0.002) {
            continue;
          }
          // Softly penalize edge-clipped shots so cleaner uncropped views win on re-capture, without blocking detection
          if (ymin <= 15 || xmin <= 15 || ymax >= 985 || xmax >= 985) {
            edgePenalty = 0.7;
          }
          const cx = (xmin + xmax) / 2;
          const cy = (ymin + ymax) / 2;
          const distFromCenter = Math.hypot(cx - 500, cy - 500) / 707;
          centerBonus = 1.15 - distFromCenter * 0.3;
          validBox = [ymin, xmin, ymax, xmax];
        }

        const frameQuality =
          sharpness * Math.min(0.65, areaRatio) * edgePenalty * centerBonus;
        const cropSig = computeCropVisualSig(canvas, detected.box_2d);
        let existingIdx = findMatchingItemIndex(
          nextItems,
          detected.name,
          detected.category
        );
        // Visual perceptual deduplication: catch same physical object even if renamed differently
        if (existingIdx === -1) {
          const detCat = (detected.category || "").trim().toLowerCase();
          for (let i = 0; i < nextItems.length; i++) {
            const exCat = (nextItems[i].category || "").trim().toLowerCase();
            if (detCat && exCat && detCat !== exCat) continue;
            const prevSig = itemVisualSigRef.current[nextItems[i].id];
            if (!prevSig || prevSig.length !== cropSig.length) continue;
            let diff = 0;
            for (let k = 0; k < cropSig.length; k++) {
              diff += Math.abs(cropSig[k] - prevSig[k]);
            }
            if (diff / cropSig.length < 12) {
              existingIdx = i;
              break;
            }
          }
        }
        const key =
          existingIdx !== -1
            ? nextItems[existingIdx].name.trim().toLowerCase()
            : detected.name.trim().toLowerCase();

        const detectedQty = Math.max(1, Math.min(12, Math.round(Number(detected.quantity) || 1)));
        if (existingIdx !== -1) {
          const prevQty = nextItems[existingIdx].quantity ?? 1;
          if (detectedQty > prevQty) {
            nextItems[existingIdx] = { ...nextItems[existingIdx], quantity: detectedQty };
            upgradedCount += 1;
          }
          const prevQuality = itemFrameQualityRef.current[key] ?? 0;
          if (frameQuality > prevQuality * 1.02) {
            const betterPhoto = cropItemFromCanvas(canvas, detected.box_2d);
            studioProcessedIdsRef.current.delete(nextItems[existingIdx].id);
            itemVisualSigRef.current[nextItems[existingIdx].id] = cropSig;
            nextItems[existingIdx] = {
              ...nextItems[existingIdx],
              image_url: betterPhoto,
            };
            itemFrameQualityRef.current[key] = frameQuality;
            upgradedCount += 1;
            confirmedBoxes.push({
              id: `${detected.name}-up-${Date.now()}`,
              label: `✓ Better photo · ${nextItems[existingIdx].name}`,
              box: validBox,
              confirmed: true,
            });
          }
          continue;
        }

        const validDisposition = "keep";
        const croppedPhoto = cropItemFromCanvas(canvas, detected.box_2d);
        const newId = Date.now() + Math.floor(Math.random() * 1000);
        itemFrameQualityRef.current[key] = frameQuality;
        itemVisualSigRef.current[newId] = cropSig;
        itemCapturedAtRef.current[newId] = Date.now();
        addedCount += 1;
        confirmedBoxes.push({
          id: `${detected.name}-${Date.now()}`,
          label: `✓ ${detected.name}`,
          box: validBox,
          confirmed: true,
        });
        const createdItem: InventoryItem = {
          name: detected.name,
          category: detected.category || "General",
          condition: detected.condition || "good",
          confidence_score: detected.confidence_score ?? 0.85,
          requires_human_review: false,
          estimated_value: Math.round(Number(detected.estimated_value) || 0),
          disposition: validDisposition,
          image_url: croppedPhoto,
          quantity: detectedQty,
          id: newId,
          property_id: property?.id ?? 1,
          room_id: roomIdRef.current ?? 1,
        };
        nextItems.push(createdItem);

        // Save to cloud Postgres in background so phone scans sync seamlessly to laptop Chrome
        if (tokenRef.current && !demoMode) {
          void pushPendingItemToCloud(createdItem);
        }
      }

      if (addedCount > 0 || upgradedCount > 0) {
        itemsRef.current = nextItems;
        setItems(nextItems);
      }
      if (confirmedBoxes.length > 0) {
        confirmedUntilRef.current = Date.now() + 1100;
        setScanBoxes(confirmedBoxes);
        if (addedCount > 0 || upgradedCount > 0) {
          setScanPhase("captured");
          if (addedCount > 0 && typeof navigator !== "undefined" && "vibrate" in navigator) {
            navigator.vibrate(30);
          }
          const latestItem = nextItems[nextItems.length - 1];
          const priceTag =
            latestItem?.estimated_value && latestItem.estimated_value > 0
              ? ` · $${latestItem.estimated_value}`
              : "";
          setCaptureToast(
            addedCount > 1
              ? `✓ Saved ${addedCount} items`
              : addedCount === 1
                ? `✓ ${latestItem?.name || "Item"}${priceTag}`
                : confirmedBoxes[0].label
          );
          window.setTimeout(() => {
            setCaptureToast(null);
            setScanPhase((prev) => (prev === "captured" ? "ready" : prev));
          }, 1100);
        } else {
          setScanPhase("ready");
        }
      } else {
        setScanPhase("ready");
      }
      if (addedCount > 0 || upgradedCount > 0) {
        const parts: string[] = [];
        if (addedCount > 0) parts.push(`+${addedCount} item${addedCount > 1 ? "s" : ""}`);
        if (upgradedCount > 0) parts.push(`${upgradedCount} photo upgraded`);
        setScanStatus(parts.join(" · "));
      } else {
        setScanStatus("Scanning...");
      }
      setScanStatus(
        addedCount > 0 ? `Added ${addedCount} item${addedCount > 1 ? "s" : ""}` : "Already in list"
      );
    } catch (err) {
      setScanStatus(
        `Scan failed: ${err instanceof Error ? err.message : "Network error"}`
      );
    } finally {
      window.clearTimeout(timeoutId);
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
        captureAndEnqueueFrame(false);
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
    }, 750);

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
    setCameraReady(false);
    setScanPhase("preparing");
    setScanBoxes([]);
  }

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    if (authLoading) return;
    setError(null);
    setAuthLoading(true);
    try {
      if (isRegister) {
        if (password !== confirmPassword) {
          setError("Passwords do not match.");
          return;
        }
        await register(email, fullName, password);
        if (phone.trim()) {
          localStorage.setItem("movingon_user_phone", phone.trim());
        }
      }
      const res = await login(email, password);
      setToken(res.access_token);
      try {
        window.localStorage.setItem("movingon_auth_token", res.access_token);
        window.localStorage.setItem("movingon_demo_mode", "false");
        window.localStorage.setItem("movingon_user_email", email);
      } catch {
        // ignore
      }

      let props = await listProperties(res.access_token);
      if (isRegister && address.trim()) {
        const created = await createProperty(res.access_token, address.trim(), address.trim());
        props = [created, ...props];
      } else if (props.length === 0) {
        const created = await createProperty(res.access_token, "My Home", "Primary Residence");
        props = [created];
      }
      const activeProp = props[0] ?? null;
      setProperty(activeProp);
      if (activeProp) {
        // Fetch rooms, items, listings and providers in parallel instead of one after another
        const [roomsRaw, existingItems, existingListings, provs] = await Promise.all([
          listRooms(res.access_token, activeProp.id),
          listItems(res.access_token, activeProp.id),
          listListings(res.access_token, activeProp.id),
          listProviders(res.access_token),
        ]);
        let rooms = roomsRaw;
        if (rooms.length === 0) {
          const defaultRoom = await createRoom(res.access_token, activeProp.id, "Home Walkthrough");
          rooms = [defaultRoom];
        }
        cacheActiveRoomId(rooms[0]?.id ?? null);
        const unlistedSet = readUnlistedIds();
        const cachedImages = readCachedItemImages();
        if (existingItems.length > 0) {
          const normalized = existingItems
            .filter((it) => !unlistedSet.has(it.id))
            .map((it) => ({
              ...it,
              disposition:
                it.disposition === "sell" ||
                it.disposition === "keep" ||
                it.disposition === "remove" ||
                it.disposition === "donate"
                  ? it.disposition
                  : "keep",
              image_url: it.image_url || cachedImages[it.id],
            }));
          setItems(normalized);
          itemsRef.current = normalized;
        }
        const activeExisting = existingListings.filter((l) => !unlistedSet.has(l.item_id));
        setListings(activeExisting);
        saveListingsToStorage(activeExisting);
        if (activeExisting.length > 0) {
          setOrdersPlaced(true);
        }
        setProviders(
          provs.length > 0
            ? provs
            : [
                { id: 1, name: "1-800-GOT-JUNK? Local Crew", service_type: "junk_removal", contact_email: "dispatch@1800gotjunk.local" },
                { id: 2, name: "Junk King — Local Hauling", service_type: "junk_removal", contact_email: "schedule@junkking.local" },
                { id: 3, name: "College Hunks Hauling Junk", service_type: "junk_removal", contact_email: "pickup@collegehunks.local" },
              ]
        );
      }
      setShowCameraModal(true);
      setStep("camera");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setAuthLoading(false);
    }
  }

  function handleEnterDemo() {
    setError(null);
    setDemoMode(true);
    setToken("demo-token");
    try {
      window.localStorage.setItem("movingon_auth_token", "demo-token");
      window.localStorage.setItem("movingon_demo_mode", "true");
    } catch {
      // ignore
    }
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

  async function handleDispositionChange(itemId: number, disposition: "sell" | "keep" | "remove" | "donate") {
    localDispositionRef.current[itemId] = { value: disposition, ts: Date.now() };
    setItems((prev) => {
      const next = prev.map((it) => (it.id === itemId ? { ...it, disposition } : it));
      itemsRef.current = next;
      return next;
    });
    if (!demoMode && token && property) {
      try {
        await approveItem(token, property.id, itemId, disposition);
      } catch {
        // Locally scanned items or non-backend dispositions (e.g. donate) stay preserved via localDispositionRef
      }
    }
  }

  async function handlePlaceAllOrders(onlyItemIds?: number[]) {
    if (ordersLoading) return;
    if (
      selectedDates.length === 0 ||
      !selectedDates.every((d) => Boolean((dateTimes[d] || "").trim()))
    ) {
      setError(
        "Please select at least one available pickup date and time window in Section 2 before posting your listings."
      );
      return;
    }
    const publishedIds = new Set(
      listings.filter((l) => l.status === "published").map((l) => l.item_id)
    );
    const sellItems =
      Array.isArray(onlyItemIds) && onlyItemIds.length > 0
        ? items.filter((it) => it.disposition === "sell" && onlyItemIds.includes(it.id))
        : items.filter((it) => it.disposition === "sell" && !publishedIds.has(it.id));
    if (sellItems.length === 0) return;
    setError(null);
    setOrdersLoading(true);
    try {
    // Ensure every sell item has completed studio photo enhancement & copy before posting
    for (const it of sellItems) {
      if (autoPrepStatus[it.id] !== "ready") {
        autoPreparedIdsRef.current.add(it.id);
        await autoPrepareSellItem(it);
      }
    }
    if (demoMode) {
      const generated: MarketplaceListing[] = sellItems.map((it, i) => ({
        id: Date.now() + i,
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
      removeUnlistedIds(sellItems.map((it) => it.id));
      setListings((prev) => {
        const merged = [...prev, ...generated];
        const seen = new Set<string>();
        const deduped = merged.filter((l) => {
          const k = `${l.platform}::${l.item_id}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        saveListingsToStorage(deduped);
        return deduped;
      });
      setOrdersPlaced(true);
      schedulePostedPhotoCleanup(sellItems.map((i) => i.id));
      return;
    }

    const activeProperty = property || propertyRef.current;
    const activeToken = token || tokenRef.current;
    const platforms =
      connectedMarketplaces.length > 0
        ? connectedMarketplaces
        : ["Facebook Marketplace"];
    const postedListings: MarketplaceListing[] = [];
    for (const it of sellItems) {
      const polished = polishedListings[it.id];
      const title = polished?.title || it.name;
      const price = roundToNearest5(it.estimated_value ?? 100);
      const description =
        polished?.description || `${it.name} in ${it.condition} condition. ${price}$ firm, door pickup.`;
      for (const platform of platforms) {
        if (activeToken && activeProperty) {
          try {
            const draft = await createListing(activeToken, activeProperty.id, it.id, {
              platform,
              title,
              description,
              price,
            });
            await publishListing(activeToken, activeProperty.id, draft.id);
            postedListings.push({ ...draft, status: "published" });
            continue;
          } catch {
            // Fall through and still post via Chrome extension + record published locally
          }
        }
        postedListings.push({
          id: Date.now() + postedListings.length + 1,
          property_id: activeProperty?.id ?? 1,
          item_id: it.id,
          platform,
          title,
          description,
          price,
          status: "published",
          external_id: null,
          external_url: null,
        });
      }
    }
    // Deduplicate by platform + item_id so we never queue the same listing twice
    const seenPostKeys = new Set<string>();
    const uniquePostedListings = postedListings.filter((l) => {
      const k = `${l.platform}::${l.item_id}`;
      if (seenPostKeys.has(k)) return false;
      seenPostKeys.add(k);
      return true;
    });
    // Trigger MovingOn Chrome Extension and WAIT for ack before marking as published
    if (typeof window !== "undefined" && uniquePostedListings.length > 0) {
      const itemMap = new Map(sellItems.map((it) => [it.id, it]));
      const acked = await new Promise<boolean>((resolve) => {
        let settled = false;
        const onAck = (e: MessageEvent) => {
          if (e.source === window && e.data?.type === "MOVINGON_POST_LISTINGS_ACK") {
            settled = true;
            window.removeEventListener("message", onAck);
            resolve(Boolean(e.data.ok));
          }
        };
        window.addEventListener("message", onAck);
        window.postMessage(
          {
            type: "MOVINGON_POST_LISTINGS",
            autoSubmit: true,
            selectedDates,
            dateTimes,
            propertyAddress: activeProperty?.address || "",
            listings: uniquePostedListings.map((l) => ({
              platform: l.platform,
              title: l.title,
              description: l.description,
              price: l.price,
              condition: itemMap.get(l.item_id)?.condition || "good",
              category: itemMap.get(l.item_id)?.category || "Miscellaneous",
              imageUrl: itemMap.get(l.item_id)?.image_url || "",
            })),
          },
          "*"
        );
        window.setTimeout(() => {
          if (!settled) {
            window.removeEventListener("message", onAck);
            resolve(false);
          }
        }, 6000);
      });
      if (!acked) {
        setError(
          "MovingOn Chrome Extension did not respond. Please reload the MovingOn extension in chrome://extensions, refresh this page, and click Post All Listings again."
        );
        return;
      }
      removeUnlistedIds(sellItems.map((it) => it.id));
      setListings((prev) => {
        const merged = [...prev, ...uniquePostedListings];
        const seen = new Set<string>();
        const deduped = merged.filter((l) => {
          const k = `${l.platform}::${l.item_id}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        saveListingsToStorage(deduped);
        return deduped;
      });
      setOrdersPlaced(true);
    }
    // Server-side Celery task purges S3/R2 photos 5m after marketplace publish; keep UI thumbnails intact during active session
    } finally {
      setOrdersLoading(false);
    }
  }

  function schedulePostedPhotoCleanup(postedItemIds: number[]) {
    // Photos stay visible for the whole session (server-side storage purge is independent of the UI).
    void postedItemIds;
  }

  async function handleMobileNativeShare(item: InventoryItem, fairPrice: number) {
    const polished = polishedListings[item.id];
    const title = polished?.title || item.name;
    const description =
      polished?.description ||
      `${item.name} in ${item.condition} condition. Part of an estate sale. Price is firm (${fairPrice}$). Local pickup.`;
    const fullText = `${title} — ${fairPrice}$\n\n${description}`;

    // Always copy ready-to-paste title, price, and estate-sale description to clipboard
    try {
      await navigator.clipboard?.writeText(fullText);
      setCopiedItemId(item.id);
      window.setTimeout(() => setCopiedItemId(null), 2500);
    } catch {
      // clipboard may be blocked in some contexts
    }

    // Open each connected marketplace's Create Listing page directly (redirects through login -> listing form automatically)
    const targetPlatforms =
      connectedMarketplaces.length > 0
        ? connectedMarketplaces
        : ["Facebook Marketplace"];
    const encodedTitle = encodeURIComponent(title);
    const urls: Record<string, string> = {
      "Facebook Marketplace": "https://www.facebook.com/marketplace/create/item",
      "Craigslist": "https://post.craigslist.org/",
      "OfferUp": "https://offerup.com/post",
      "Mercari": "https://www.mercari.com/sell/",
      "Poshmark": "https://poshmark.com/create-listing",
      "Nextdoor": "https://nextdoor.com/for_sale_and_free/",
      "eBay": `https://www.ebay.com/sl/prelist/suggest?title=${encodedTitle}`,
    };
    const primaryUrl = urls[targetPlatforms[0]] || urls["Facebook Marketplace"];
    window.open(primaryUrl, "_blank", "noopener,noreferrer");
  }

  async function handleBookJunkProvider(provider: ServiceProvider) {
    const date = selectedDates[0] || "2026-12-10";
    setBookingProviderId(provider.id);
    try {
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
    } finally {
      setBookingProviderId(null);
    }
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

          <form onSubmit={handleAuth} className="mo-form" method="post" action="#">
            {isRegister && (
              <>
                <input
                  className="mo-input"
                  name="address"
                  autoComplete="street-address"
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
                <input
                  className="mo-input"
                  type="tel"
                  placeholder="Phone number (for pickup alerts)"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </>
            )}
            <input
              className="mo-input"
              type="email"
              name="email"
              autoComplete="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <input
              className="mo-input"
              type="password"
              name="password"
              autoComplete={isRegister ? "new-password" : "current-password"}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {isRegister && (
              <input
                className="mo-input"
                type="password"
                placeholder="Confirm password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            )}
            <button
              className={`mo-btn mo-btn-primary${authLoading ? " is-loading" : ""}`}
              type="submit"
              disabled={!hydrated || authLoading}
            >
              {authLoading
                ? isRegister
                  ? "Creating account"
                  : "Signing in"
                : isRegister
                  ? "Create account"
                  : "Sign in"}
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
          .mo-btn:disabled {
            opacity: 0.6;
            cursor: default;
          }
          .mo-btn.is-loading::before {
            content: "";
            display: inline-block;
            width: 12px;
            height: 12px;
            margin-right: 8px;
            vertical-align: -2px;
            border: 2px solid currentColor;
            border-right-color: transparent;
            border-radius: 50%;
            animation: mo-spin 0.7s linear infinite;
          }
          @keyframes mo-spin {
            to {
              transform: rotate(360deg);
            }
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
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="mo-brand">MOVINGON</span>
          {property?.address && <span className="mo-prop">{property.address}</span>}
        </div>
        <nav className="mo-steps" aria-label="Workflow steps">
          <button
            className={`mo-step ${step === "camera" ? "active" : ""}`}
            onClick={() => goToStep("camera")}
          >
            <span className="mo-step-num">1</span>
            <span>Scan</span>
          </button>
          <button
            className={`mo-step ${step === "review" ? "active" : ""}`}
            onClick={() => {
              stopCamera();
              setRetakeItemId(null);
              goToStep("review");
            }}
          >
            <span className="mo-step-num">2</span>
            <span>Choose ({items.length})</span>
          </button>
          <button
            className={`mo-step ${step === "schedule" ? "active" : ""}`}
            onClick={() => {
              stopCamera();
              setRetakeItemId(null);
              goToStep("schedule");
            }}
          >
            <span className="mo-step-num">3</span>
            <span>Orders &amp; Pickups</span>
          </button>
        </nav>
      </header>

      {/* Sleek desktop quick step navigation bar */}
      <div className="mo-desktop-nav">
        <button
          type="button"
          className="mo-btn mo-btn-secondary"
          disabled={step === "camera"}
          style={{ padding: "7px 14px", fontSize: 12 }}
          onClick={() => {
            stopCamera();
            setRetakeItemId(null);
            goToStep(step === "schedule" ? "review" : "camera");
          }}
        >
          ← {step === "schedule" ? "Back to Choose" : "Back to Scan"}
        </button>
        <span className="mo-muted" style={{ fontSize: 12, fontWeight: 500 }}>
          {step === "camera"
            ? "Step 1 of 3 · Scan Rooms"
            : step === "review"
              ? `Step 2 of 3 · Review & Organize (${items.length} items)`
              : "Step 3 of 3 · List & Schedule Pickups"}
        </span>
        {step === "schedule" ? (
          <div style={{ width: 120 }} aria-hidden="true" />
        ) : (
          <button
            type="button"
            className="mo-btn mo-btn-primary"
            style={{ padding: "7px 14px", fontSize: 12 }}
            onClick={() => {
              stopCamera();
              setRetakeItemId(null);
              goToStep(step === "camera" ? "review" : "schedule");
            }}
          >
            {step === "camera" ? "Next: Choose →" : "Next: Orders →"}
          </button>
        )}
      </div>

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

            {/* Preparing overlay while camera stream initializes */}
            {cameraActive && !cameraReady && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background: "rgba(18, 18, 18, 0.72)",
                  backdropFilter: "blur(8px)",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 12,
                  zIndex: 25,
                  color: "#ffffff",
                }}
              >
                <div
                  style={{
                    width: 28,
                    height: 28,
                    border: "2px solid rgba(255,255,255,0.25)",
                    borderTopColor: "#ffffff",
                    borderRadius: "50%",
                    animation: "moSpin 0.9s linear infinite",
                  }}
                />
                <div style={{ fontSize: 13, fontWeight: 500, letterSpacing: "0.01em" }}>
                  Preparing camera...
                </div>
              </div>
            )}

            {/* Minimal White Corner Reticle Brackets */}
            {cameraActive && cameraReady && (
              <div
                style={{
                  position: "absolute",
                  inset: "12% 10% 20% 10%",
                  pointerEvents: "none",
                  zIndex: 10,
                }}
              >
                {(
                  [
                    { top: 0, left: 0, borderTop: "2px solid", borderLeft: "2px solid", borderTopLeftRadius: 14 },
                    { top: 0, right: 0, borderTop: "2px solid", borderRight: "2px solid", borderTopRightRadius: 14 },
                    { bottom: 0, left: 0, borderBottom: "2px solid", borderLeft: "2px solid", borderBottomLeftRadius: 14 },
                    { bottom: 0, right: 0, borderBottom: "2px solid", borderRight: "2px solid", borderBottomRightRadius: 14 },
                  ] as const
                ).map((corner, idx) => (
                  <div
                    key={idx}
                    style={{
                      position: "absolute",
                      width: 24,
                      height: 24,
                      ...corner,
                      borderColor:
                        scanPhase === "captured"
                          ? "#ffffff"
                          : scanPhase === "blurry"
                            ? "rgba(255,255,255,0.45)"
                            : "rgba(255,255,255,0.88)",
                      boxShadow:
                        scanPhase === "captured"
                          ? "0 0 12px rgba(255,255,255,0.8)"
                          : "none",
                      transition: "all 0.25s ease",
                    }}
                  />
                ))}
              </div>
            )}

            {/* Top Frosted White Status Pill */}
            <div
              style={{
                position: "absolute",
                top: 14,
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: 22,
                pointerEvents: "none",
                maxWidth: "90%",
              }}
            >
              <div
                style={{
                  background: "rgba(255, 255, 255, 0.92)",
                  backdropFilter: "blur(10px)",
                  color:
                    scanPhase === "captured" || captureToast
                      ? "#15803d"
                      : "#111827",
                  padding: "7px 16px",
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 600,
                  letterSpacing: "0.01em",
                  boxShadow: "0 4px 16px rgba(0,0,0,0.16)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  transition: "color 0.2s ease",
                }}
              >
                {!cameraActive
                  ? hasScannedOnce
                    ? "Paused"
                    : "Ready"
                  : !cameraReady
                    ? "Preparing camera..."
                    : captureToast
                      ? captureToast
                      : scanPhase === "blurry"
                        ? "Hold steady"
                        : items.length > 0
                          ? `${items.length} saved${queuedCount > 0 ? " · scanning" : ""}`
                          : queuedCount > 0
                            ? "Scanning..."
                            : "Ready"}
              </div>
              {cameraError && (
                <div
                  style={{
                    marginTop: 6,
                    background: "rgba(255,255,255,0.94)",
                    color: "#b91c1c",
                    padding: "5px 12px",
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 600,
                    textAlign: "center",
                    boxShadow: "0 2px 10px rgba(0,0,0,0.15)",
                  }}
                >
                  {cameraError}
                </div>
              )}
            </div>

            {/* Calm Frosted White Captured Thumbnail Strip */}
            {cameraActive && items.length > 0 && (
              <div
                style={{
                  position: "absolute",
                  bottom: 12,
                  left: 12,
                  right: 12,
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "6px 10px",
                  background: "rgba(255, 255, 255, 0.88)",
                  backdropFilter: "blur(10px)",
                  borderRadius: 14,
                  boxShadow: "0 4px 16px rgba(0,0,0,0.14)",
                  zIndex: 20,
                  overflowX: "auto",
                }}
              >
                <span
                  style={{
                    color: "#111827",
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "0 4px",
                    whiteSpace: "nowrap",
                  }}
                >
                  {items.length} saved
                </span>
                {items
                  .slice(-5)
                  .reverse()
                  .map((it) => (
                    <div
                      key={it.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        background: "rgba(17, 24, 39, 0.06)",
                        borderRadius: 10,
                        padding: "3px 8px 3px 3px",
                        flexShrink: 0,
                      }}
                    >
                      {it.image_url && (
                        <img
                          src={it.image_url}
                          alt={it.name}
                          style={{
                            width: 26,
                            height: 26,
                            objectFit: "cover",
                            borderRadius: 7,
                          }}
                        />
                      )}
                      <span
                        style={{
                          color: "#111827",
                          fontSize: 11,
                          fontWeight: 500,
                          maxWidth: 88,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {it.name}{(it.quantity ?? 1) > 1 ? ` ×${it.quantity}` : ""}
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* Clean thumb-friendly mobile action bar */}
          {retakeItemId !== null ? (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <button
                className="mo-btn"
                style={{ padding: "13px 16px", fontSize: 14 }}
                onClick={() => {
                  setRetakeItemId(null);
                  stopCamera();
                  goToStep("review");
                }}
              >
                Cancel Retake
              </button>
              <button
                className="mo-btn mo-btn-primary"
                style={{ padding: "13px 16px", fontSize: 14 }}
                onClick={captureRetakeFromCamera}
              >
                Capture New Photo
              </button>
            </div>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 10,
              }}
            >
              <button
                className="mo-btn"
                style={{ padding: "13px 16px", fontSize: 14 }}
                onClick={() => {
                  if (cameraActive) {
                    stopCamera();
                  } else {
                    void handleAllowCamera();
                  }
                }}
              >
                {cameraActive
                  ? "Pause Scan"
                  : hasScannedOnce
                    ? "Resume Scan"
                    : "Begin Scan"}
              </button>
              <button
                className="mo-btn mo-btn-primary"
                style={{ padding: "13px 16px", fontSize: 14 }}
                onClick={() => {
                  stopCamera();
                  goToStep("review");
                }}
              >
                {items.length > 0 ? `Review (${items.length})` : "Done"}
              </button>
            </div>
          )}

          <div className="mo-panel" style={{ padding: 16 }}>
            <div className="mo-panel-head" style={{ marginBottom: 12 }}>
              <div>
                <h2 className="mo-h2" style={{ fontSize: 16 }}>
                  Scanned Items ({items.length})
                </h2>
                <p className="mo-muted" style={{ fontSize: 12 }}>
                  {items.length === 0
                    ? "Tap Begin Scan and pan smoothly around the room."
                    : "Newest captures appear first. Tap Review when finished."}
                </p>
              </div>
              {items.length > 0 && (
                <span className="mo-tag">
                  Est. $
                  {items
                    .reduce((sum, it) => sum + (it.estimated_value ?? 0), 0)
                    .toLocaleString()}
                </span>
              )}
            </div>

            {items.length > 0 && (
              <ul className="mo-list">
                {[...items].reverse().map((item) => (
                  <li
                    key={item.id}
                    className="mo-list-row"
                    style={{ padding: "10px 12px" }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                      {item.image_url && (
                        <img
                          src={item.image_url}
                          alt={item.name}
                          loading="lazy"
                          decoding="async"
                          style={{
                            width: 52,
                            height: 52,
                            objectFit: "cover",
                            borderRadius: 10,
                            flexShrink: 0,
                          }}
                        />
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 600,
                            fontSize: 14,
                            color: "#111111",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {item.name}
                        </div>
                        <div className="mo-muted" style={{ fontSize: 12 }}>
                          {item.category}
                        </div>
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 14,
                        fontWeight: 700,
                        color: "#111111",
                        flexShrink: 0,
                      }}
                    >
                      ${item.estimated_value ?? 0}
                    </span>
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
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  className="mo-btn mo-btn-secondary"
                  onClick={() => {
                    goToStep("camera");
                    void handleAllowCamera();
                  }}
                >
                  Resume Scanning
                </button>
                {items.length > 0 && (
                  <button
                    type="button"
                    className="mo-btn mo-btn-secondary"
                    style={{ color: "#b91c1c" }}
                    onClick={() => {
                      const ids = items.map((i) => i.id);
                      ids.forEach((id) => deletedIdsRef.current.add(id));
                      setItems([]);
                      itemsRef.current = [];
                      if (tokenRef.current && propertyRef.current) {
                        const tok = tokenRef.current;
                        const pid = propertyRef.current.id;
                        ids.forEach((id) => {
                          if (id < 1000000000) {
                            void deleteInventoryItem(tok, pid, id).catch(() => {});
                          }
                        });
                      }
                    }}
                  >
                    Clear All
                  </button>
                )}
              </div>
            </div>

            <ul className="mo-list">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="mo-list-row"
                  style={{ position: "relative", paddingRight: 36 }}
                >
                  <button
                    type="button"
                    aria-label={`Delete ${item.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteItem(item.id);
                    }}
                    style={{
                      position: "absolute",
                      top: 8,
                      right: 8,
                      width: 30,
                      height: 30,
                      borderRadius: "50%",
                      border: "none",
                      background: "rgba(220, 38, 38, 0.08)",
                      color: "#dc2626",
                      fontWeight: 700,
                      fontSize: 14,
                      lineHeight: "30px",
                      cursor: "pointer",
                      padding: 0,
                      zIndex: 5,
                    }}
                  >
                    ✕
                  </button>
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    {item.image_url && (
                      <img
                        src={item.image_url}
                        alt={item.name}
                        loading="lazy"
                        decoding="async"
                        style={{
                          width: 88,
                          height: 88,
                          objectFit: "cover",
                          borderRadius: 12,
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <div>
                      <strong>{item.name}{(item.quantity ?? 1) > 1 ? ` ×${item.quantity}` : ""}</strong>
                      <div
                        className="mo-muted"
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          marginBottom: 6,
                          flexWrap: "wrap",
                        }}
                      >
                        <span>{item.category} · Est. $</span>
                        <input
                          type="number"
                          min={0}
                          value={item.estimated_value ?? 0}
                          onChange={(e) => handleUpdateItemPrice(item.id, e.target.value)}
                          aria-label={`Price for ${item.name}`}
                          style={{
                            width: 74,
                            padding: "2px 6px",
                            border: "1px solid #e2e2df",
                            borderRadius: 8,
                            fontSize: 12,
                            fontWeight: 600,
                            color: "#111111",
                            background: "#fafaf9",
                          }}
                        />
                        {priceNotes[item.id]?.collectible && (
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              background: "#fef3c7",
                              color: "#92400e",
                              padding: "2px 7px",
                              borderRadius: 999,
                            }}
                          >
                            Collectible
                          </span>
                        )}
                      </div>
                      {priceNotes[item.id]?.note && (
                        <div
                          style={{
                            fontSize: 11,
                            color: "#52525b",
                            marginBottom: 6,
                            maxWidth: 230,
                          }}
                        >
                          {priceNotes[item.id]?.range ? `${priceNotes[item.id]?.range} · ` : ""}
                          {priceNotes[item.id]?.note}
                        </div>
                      )}
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="mo-btn mo-btn-secondary"
                          style={{ padding: "4px 11px", fontSize: 11 }}
                          onClick={() => {
                            setRetakeItemId(item.id);
                            goToStep("camera");
                            void handleAllowCamera();
                          }}
                        >
                          Retake
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="mo-seg">
                    {(["sell", "keep", "remove", "donate"] as const).map((choice) => (
                      <button
                        key={choice}
                        type="button"
                        className={`mo-seg-btn ${item.disposition === choice ? "active" : ""}`}
                        onClick={() => handleDispositionChange(item.id, choice)}
                      >
                        {choice === "sell"
                          ? "Sell"
                          : choice === "keep"
                            ? "Keep"
                            : choice === "remove"
                              ? "Junk"
                              : "Donate"}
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
                onClick={() => goToStep("schedule")}
              >
                Continue to Orders &amp; Dates
              </button>
            </div>
          </div>
        </main>
      )}

      {/* STEP 3: PLACE ORDERS, PICK DATES, LOCAL JUNK REMOVAL */}
      {step === "schedule" && (() => {
        const previewItem =
          previewItemId !== null
            ? items.find((i) => i.id === previewItemId) || null
            : null;
        const previewPrice = previewItem
          ? roundToNearest5(previewItem.estimated_value ?? 100)
          : 0;
        const previewPolished = previewItem
          ? polishedListings[previewItem.id]
          : undefined;
        const previewPosted = previewItem
          ? listings.find((l) => l.item_id === previewItem.id)
          : undefined;
        const previewTitle = previewItem
          ? previewPolished?.title ??
            previewPosted?.title ??
            `${previewItem.name} — ${previewItem.condition} condition`
          : "";
        const previewDesc = previewItem
          ? previewPolished?.description ??
            previewPosted?.description ??
            `${previewItem.name} in ${previewItem.condition} condition, part of an estate sale. ${previewPrice}$ firm, door pickup.`
          : "";

        return (
        <main className="mo-main">
          {previewItem && (
            <div
              className="mo-modal-backdrop"
              onClick={() => setPreviewItemId(null)}
            >
              <div
                className="mo-modal"
                style={{ maxWidth: 460, width: "92%", padding: 18, position: "relative" }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  aria-label="Close preview"
                  onClick={() => setPreviewItemId(null)}
                  style={{
                    position: "absolute",
                    top: 12,
                    right: 12,
                    width: 28,
                    height: 28,
                    borderRadius: "50%",
                    border: "1px solid #e5e5e5",
                    background: "#ffffff",
                    color: "#111111",
                    fontWeight: 700,
                    fontSize: 14,
                    cursor: "pointer",
                  }}
                >
                  ✕
                </button>
                {previewItem.image_url && (
                  <img
                    src={previewItem.image_url}
                    alt={previewTitle}
                    style={{
                      width: "100%",
                      aspectRatio: "1 / 1",
                      objectFit: "cover",
                      borderRadius: 12,
                      marginBottom: 14,
                      background: "#f3f4f6",
                    }}
                  />
                )}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{previewTitle}</h3>
                  <strong style={{ fontSize: 18, whiteSpace: "nowrap" }}>{previewPrice}$</strong>
                </div>
                <div className="mo-muted" style={{ marginTop: 4, marginBottom: 10, fontSize: 12 }}>
                  Condition: {previewItem.condition} · Local Pickup
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: 14,
                    lineHeight: 1.5,
                    color: "#222222",
                    whiteSpace: "pre-line",
                  }}
                >
                  {previewDesc}
                </p>
              </div>
            </div>
          )}
          <div
            className="mo-panel"
            style={{
              padding: "14px 18px",
              background: pickupAlertsPermission === "granted" ? "#f0fdf4" : "#ffffff",
              borderColor: pickupAlertsPermission === "granted" ? "#bbf7d0" : undefined,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div style={{ fontSize: 13 }}>
              <strong>
                {pickupAlertsPermission === "granted"
                  ? "✓ Email & Text Pickup Alerts Enabled"
                  : pickupAlertsPermission === "declined"
                    ? "Pickup Alerts Off"
                    : "Enable Email & Text Pickup Alerts?"}
              </strong>
              <div className="mo-muted" style={{ fontSize: 12 }}>
                {pickupAlertsPermission === "granted"
                  ? "You will receive email & SMS alerts for confirmed Marketplace, Junk Pickup, and Harborlight Donation pickups."
                  : "Get notified by email and text for confirmed Marketplace, Junk Pickup, and Harborlight Donation pickups."}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
              {pickupAlertsPermission !== "granted" && (
                <button
                  type="button"
                  className="mo-btn mo-btn-primary"
                  style={{ padding: "6px 12px", fontSize: 12 }}
                  onClick={() => {
                    setPickupAlertsPermission("granted");
                    window.localStorage.setItem("movingon_pickup_alert_permission", "granted");
                  }}
                >
                  Allow Email &amp; Text Alerts
                </button>
              )}
              {pickupAlertsPermission === "unset" ? (
                <button
                  type="button"
                  className="mo-btn mo-btn-secondary"
                  style={{ padding: "6px 12px", fontSize: 12 }}
                  onClick={() => {
                    setPickupAlertsPermission("declined");
                    window.localStorage.setItem("movingon_pickup_alert_permission", "declined");
                  }}
                >
                  Not Now
                </button>
              ) : pickupAlertsPermission === "granted" ? (
                <button
                  type="button"
                  className="mo-btn mo-btn-secondary"
                  style={{ padding: "6px 12px", fontSize: 12 }}
                  onClick={() => {
                    setPickupAlertsPermission("declined");
                    window.localStorage.setItem("movingon_pickup_alert_permission", "declined");
                  }}
                >
                  Turn Off
                </button>
              ) : null}
            </div>
          </div>

          <div
            className="mo-panel mo-desktop-only"
            style={{
              padding: "14px 18px",
              background: "#ffffff",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div style={{ fontSize: 13 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <strong>MovingOn Auto-Poster Chrome Extension</strong>
                {extensionReady && (
                  <span
                    className="mo-tag"
                    style={{ background: "#dcfce7", color: "#15803d", fontSize: 11 }}
                  >
                    ✓ Connected
                  </span>
                )}
              </div>
              <div className="mo-muted" style={{ fontSize: 12 }}>
                Install the Chrome extension to auto-publish listings, unlist items, and enable live AI Seller replies.
              </div>
            </div>
            <a
              href="https://github.com/OKAYMIMOT/movingon/archive/refs/heads/main.zip"
              target="_blank"
              rel="noopener noreferrer"
              className="mo-btn mo-btn-primary"
              style={{ textDecoration: "none", padding: "8px 16px", fontSize: 12, flexShrink: 0 }}
              title="Download the MovingOn Chrome Extension (unzip and load the extension/ folder in chrome://extensions)"
            >
              ⬇ Download Extension
            </a>
          </div>

          <div className="mo-panel">
            <div className="mo-panel-head">
              <div>
                <h2 className="mo-h2">1. Place Marketplace Orders</h2>
                <p className="mo-muted">
                  {items.filter((i) => i.disposition === "sell").length} items selected for sale across your connected accounts.
                </p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {(() => {
                  const publishedIds = new Set(
                    listings.filter((l) => l.status === "published").map((l) => l.item_id)
                  );
                  const unlistedSellItems = items.filter(
                    (i) => i.disposition === "sell" && !publishedIds.has(i.id)
                  );
                  const hasUnlisted = unlistedSellItems.length > 0;
                  const datesValid =
                    selectedDates.length > 0 &&
                    selectedDates.every((d) => Boolean((dateTimes[d] || "").trim()));
                  const btnLabel = ordersLoading
                    ? "Listing..."
                    : !hasUnlisted && listings.length > 0
                    ? "✓ All Listed"
                    : listings.length > 0 && hasUnlisted
                    ? `Post ${unlistedSellItems.length} New ${unlistedSellItems.length === 1 ? "Listing" : "Listings"}`
                    : "Post All Listings";
                  return (
                    <>
                      <button
                        className={`mo-btn mo-btn-primary${ordersLoading ? " is-loading" : ""}`}
                        onClick={() => void handlePlaceAllOrders()}
                        disabled={ordersLoading || !hasUnlisted || !datesValid}
                        title={
                          !datesValid
                            ? "Select at least one pickup date and time window in Section 2 first"
                            : undefined
                        }
                      >
                        {btnLabel}
                      </button>
                      {!datesValid && hasUnlisted && (
                        <span style={{ fontSize: 12, color: "#b45309", alignSelf: "center" }}>
                          Select pickup dates &amp; time in Section 2 to enable posting
                        </span>
                      )}
                    </>
                  );
                })()}
                {(ordersPlaced || listings.length > 0) && (
                  <button
                    type="button"
                    className="mo-btn mo-btn-secondary"
                    style={{ color: "#b91c1c" }}
                    onClick={() => {
                      const titlesToUnlist = listings.map((l) => l.title).filter(Boolean);
                      const unlistedItemIds = new Set(listings.map((l) => l.item_id));
                      if (typeof window !== "undefined") {
                        window.postMessage(
                          { type: "MOVINGON_UNLIST_LISTINGS", titles: titlesToUnlist, unlistAll: true },
                          "*"
                        );
                      }
                      addUnlistedIds(Array.from(unlistedItemIds));
                      unlistedItemIds.forEach((id) => deletedIdsRef.current.add(id));
                      setItems((prev) => {
                        const next = prev.filter((it) => !unlistedItemIds.has(it.id));
                        itemsRef.current = next;
                        return next;
                      });
                      if (tokenRef.current && propertyRef.current) {
                        const tok = tokenRef.current;
                        const pid = propertyRef.current.id;
                        unlistedItemIds.forEach((id) => {
                          if (id < 1000000000) {
                            void deleteInventoryItem(tok, pid, id).catch(() => {});
                          }
                        });
                      }
                      setOrdersPlaced(false);
                      setListings([]);
                      saveListingsToStorage([]);
                    }}
                  >
                    Unlist All Posts
                  </button>
                )}
              </div>
            </div>

            <div className="mo-mp-bar">
              <span className="mo-muted" style={{ fontWeight: 600, color: "#111111" }}>
                Connect Marketplaces:
              </span>
              {extensionReady && (
                <span
                  className="mo-tag"
                  style={{ background: "#dcfce7", color: "#15803d", fontSize: 11 }}
                >
                  ✓ Auto-Poster Active
                </span>
              )}
              {[
                { name: "Facebook Marketplace", url: "https://www.facebook.com/marketplace/" },
                { name: "Craigslist", url: "https://post.craigslist.org/" },
                { name: "OfferUp", url: "https://offerup.com/login/" },
                { name: "Nextdoor", url: "https://nextdoor.com/for_sale_and_free/" },
                { name: "eBay", url: "https://signin.ebay.com/" },
                { name: "Mercari", url: "https://www.mercari.com/sell/" },
                { name: "Poshmark", url: "https://poshmark.com/create-listing" },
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

            <p className="mo-muted" style={{ marginBottom: 10 }}>
              All items below are AI-verified for condition and priced at fair market average based on comparable sold listings, with local pickup available.
            </p>
            <div
              style={{
                marginBottom: 12,
                padding: "9px 12px",
                borderRadius: 10,
                background: "#fffbeb",
                border: "1px solid #fde68a",
                color: "#92400e",
                fontSize: 12,
                lineHeight: 1.45,
              }}
            >
              <strong>Price &amp; Title Check:</strong> Please double-check your listing titles and prices before posting to make sure collectibles, antiques, and high-ticket appliances are priced appropriately.
            </div>
            {photoActionError && (
              <p className="mo-muted" style={{ marginBottom: 10, color: "#b91c1c" }}>
                {photoActionError}
              </p>
            )}

            <ul className="mo-list">
              {(() => {
                const sellItemsList = items.filter((i) => i.disposition === "sell");
                const sellItemIds = new Set(sellItemsList.map((i) => i.id));
                const cachedImgs = readCachedItemImages();
                // Always include any published MovingOn listings even if their InventoryItem isn't in `items` yet
                const publishedOnlyItems: Array<InventoryItem & { image_url?: string }> = [];
                const seenExtraIds = new Set<number>();
                for (const l of listings) {
                  if (
                    l.status === "published" &&
                    !sellItemIds.has(l.item_id) &&
                    !seenExtraIds.has(l.item_id)
                  ) {
                    seenExtraIds.add(l.item_id);
                    publishedOnlyItems.push({
                      id: l.item_id,
                      property_id: l.property_id,
                      room_id: roomIdRef.current ?? 1,
                      name: l.title,
                      category: "Household Item",
                      condition: "good",
                      disposition: "sell",
                      estimated_value: l.price,
                      confidence_score: 1.0,
                      requires_human_review: false,
                      image_url: cachedImgs[l.item_id],
                    });
                  }
                }
                return [...sellItemsList, ...publishedOnlyItems];
              })().map((item) => {
                  const posted = listings.find((l) => l.item_id === item.id && l.status === "published");
                  const fairPrice = roundToNearest5(item.estimated_value ?? 100);
                  const polished = polishedListings[item.id];
                  const readyTitle =
                    polished?.title ??
                    posted?.title ??
                    `${item.name} — ${item.condition} condition`;
                  const readyDesc =
                    polished?.description ??
                    posted?.description ??
                    `AI-verified ${item.category ?? "item"} in ${item.condition} condition. Priced at fair market average (${fairPrice}$) based on comparable sold listings. Local pickup available.`;
                  return (
                    <li key={item.id} className="mo-list-row" style={{ alignItems: "flex-start" }}>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setPreviewItemId(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setPreviewItemId(item.id);
                          }
                        }}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          flex: 1,
                          cursor: "pointer",
                        }}
                      >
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
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <input
                              type="text"
                              value={readyTitle}
                              aria-label={`Edit name for ${item.name}`}
                              onClick={(e) => e.stopPropagation()}
                              onKeyDown={(e) => e.stopPropagation()}
                              onKeyUp={(e) => {
                                if (e.key === " ") e.preventDefault();
                                e.stopPropagation();
                              }}
                              onChange={(e) => handleUpdateItemName(item.id, e.target.value)}
                              style={{
                                fontWeight: 700,
                                fontSize: 14,
                                color: "#111111",
                                background: "transparent",
                                border: "1px solid transparent",
                                borderBottom: "1px dashed #d4d4d4",
                                borderRadius: 4,
                                padding: "2px 4px",
                                width: "100%",
                                maxWidth: 320,
                              }}
                            />
                            {(item.quantity ?? 1) > 1 && (
                              <span className="mo-tag" style={{ flexShrink: 0 }}>×{item.quantity}</span>
                            )}
                          </div>
                          <div
                            className="mo-muted"
                            style={{
                              marginTop: 4,
                              color: "#111111",
                              fontWeight: 600,
                              display: "flex",
                              alignItems: "center",
                              gap: 4,
                              flexWrap: "wrap",
                            }}
                          >
                            <span>Fair Avg Price: $</span>
                            <input
                              type="number"
                              min={0}
                              value={item.estimated_value ?? 0}
                              aria-label={`Edit price for ${item.name}`}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => handleUpdateItemPrice(item.id, e.target.value)}
                              style={{
                                width: 72,
                                padding: "2px 6px",
                                border: "1px solid #d4d4d4",
                                borderRadius: 6,
                                fontSize: 13,
                                fontWeight: 700,
                                color: "#111111",
                                background: "#fafaf9",
                              }}
                            />
                            {posted ? <span>· Posted on {posted.platform}</span> : null}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span className="mo-tag">
                          {posted
                            ? posted.status
                            : autoPrepStatus[item.id] === "polishing_photo"
                            ? "Polishing photo..."
                            : autoPrepStatus[item.id] === "writing_copy"
                            ? "Writing listing..."
                            : autoPrepStatus[item.id] === "ready"
                            ? "Studio Ready"
                            : "Ready to post"}
                        </span>
                        <button
                          type="button"
                          className="mo-btn mo-btn-secondary"
                          style={{ padding: "6px 12px", fontSize: 12 }}
                          onClick={() => setPreviewItemId(item.id)}
                        >
                          View Listing
                        </button>
                        {!posted && (
                          <button
                            type="button"
                            className="mo-btn mo-btn-primary"
                            style={{ padding: "6px 12px", fontSize: 12 }}
                            disabled={
                              ordersLoading ||
                              selectedDates.length === 0 ||
                              !selectedDates.every((d) => Boolean((dateTimes[d] || "").trim()))
                            }
                            onClick={() => void handlePlaceAllOrders([item.id])}
                          >
                            {ordersLoading ? "Listing..." : "Post Listing"}
                          </button>
                        )}
                        {posted && (
                          <button
                            type="button"
                            className="mo-btn mo-btn-secondary"
                            style={{ padding: "6px 10px", fontSize: 12, color: "#b91c1c" }}
                            onClick={() => {
                              const titleToUnlist = posted.title || readyTitle;
                              if (typeof window !== "undefined" && titleToUnlist) {
                                window.postMessage(
                                  { type: "MOVINGON_UNLIST_LISTINGS", titles: [titleToUnlist] },
                                  "*"
                                );
                              }
                              addUnlistedIds([item.id]);
                              deletedIdsRef.current.add(item.id);
                              setItems((prev) => {
                                const next = prev.filter((it) => it.id !== item.id);
                                itemsRef.current = next;
                                return next;
                              });
                              if (tokenRef.current && propertyRef.current && item.id < 1000000000) {
                                void deleteInventoryItem(tokenRef.current, propertyRef.current.id, item.id).catch(() => {});
                              }
                              setListings((prev) => {
                                const next = prev.filter((l) => l.item_id !== item.id);
                                saveListingsToStorage(next);
                                if (next.length === 0) setOrdersPlaced(false);
                                return next;
                              });
                            }}
                          >
                            Unlist
                          </button>
                        )}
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
            {(() => {
              const now = new Date();
              const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
              const viewDate = new Date(todayStart.getFullYear(), todayStart.getMonth() + calendarMonthOffset, 1);
              const viewYear = viewDate.getFullYear();
              const viewMonth = viewDate.getMonth();
              const monthLabel = viewDate.toLocaleString("en-US", { month: "long", year: "numeric" });
              const firstDow = viewDate.getDay();
              const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
              const availableDaysInMonth = Array.from({ length: daysInMonth }, (_, i) =>
                new Date(viewYear, viewMonth, i + 1)
              ).filter((d) => d >= todayStart).length;

              return (
                <>
                  <div className="mo-cal-header">
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <button
                        type="button"
                        className="mo-btn mo-btn-secondary"
                        style={{ padding: "4px 10px", fontSize: 12 }}
                        disabled={calendarMonthOffset === 0}
                        onClick={() => setCalendarMonthOffset((m) => Math.max(0, m - 1))}
                      >
                        ←
                      </button>
                      <strong>{monthLabel}</strong>
                      <button
                        type="button"
                        className="mo-btn mo-btn-secondary"
                        style={{ padding: "4px 10px", fontSize: 12 }}
                        disabled={calendarMonthOffset >= 3}
                        onClick={() => setCalendarMonthOffset((m) => Math.min(3, m + 1))}
                      >
                        →
                      </button>
                    </div>
                    <span className="mo-muted">
                      {availableDaysInMonth} days available · {selectedDates.length} selected
                    </span>
                  </div>
                  <div className="mo-cal-grid">
                    {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                      <div key={d} className="mo-cal-dow">
                        {d}
                      </div>
                    ))}
                    {Array.from({ length: firstDow }, (_, i) => (
                      <div key={`empty-${i}`} />
                    ))}
                    {Array.from({ length: daysInMonth }, (_, i) => {
                      const day = i + 1;
                      const cellDate = new Date(viewYear, viewMonth, day);
                      const isPast = cellDate < todayStart;
                      const isToday = cellDate.getTime() === todayStart.getTime();
                      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                      const active = selectedDates.includes(iso);
                      return (
                        <button
                          key={iso}
                          type="button"
                          disabled={isPast}
                          className={`mo-cal-day ${active ? "active" : ""}`}
                          style={
                            isPast
                              ? {
                                  opacity: 0.3,
                                  cursor: "not-allowed",
                                  textDecoration: "line-through",
                                  background: "#f3f4f6",
                                }
                              : isToday && !active
                                ? { borderColor: "#111111", fontWeight: 700 }
                                : undefined
                          }
                          onClick={() => {
                            if (isPast) return;
                            const isRemoving = selectedDates.includes(iso);
                            setSelectedDates((prev) =>
                              prev.includes(iso) ? prev.filter((x) => x !== iso) : [...prev, iso].sort()
                            );
                            if (!isRemoving) {
                              setDateHourRanges((prev) =>
                                prev[iso] ? prev : { ...prev, [iso]: { start: 9, end: 17 } }
                              );
                              setDateTimes((prev) =>
                                (prev[iso] || "").trim()
                                  ? prev
                                  : { ...prev, [iso]: `${formatHourLabel(9)}–${formatHourLabel(17)}` }
                              );
                            }
                          }}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </div>
                </>
              );
            })()}
            {selectedDates.length > 0 && (
              <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
                <strong style={{ fontSize: 13 }}>Pickup Time Windows</strong>
                {selectedDates.map((iso) => {
                  const range = dateHourRanges[iso] || { start: 9, end: 17 };
                  return (
                    <div
                      key={iso}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        padding: "8px 10px",
                        border: "1px solid #e5e5e5",
                        borderRadius: 8,
                        background: "#fafafa",
                      }}
                    >
                      <span style={{ fontSize: 13, fontWeight: 600 }}>{iso}</span>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <select
                          className="mo-input"
                          style={{ width: "auto", padding: "6px 8px", fontSize: 13 }}
                          value={range.start}
                          onChange={(e) => {
                            const start = Number(e.target.value);
                            const end = range.end <= start ? Math.min(23, start + 1) : range.end;
                            setDateHourRanges((prev) => ({
                              ...prev,
                              [iso]: { start, end },
                            }));
                            setDateTimes((prev) => ({
                              ...prev,
                              [iso]: `${formatHourLabel(start)}–${formatHourLabel(end)}`,
                            }));
                          }}
                        >
                          {HOUR_OPTIONS.slice(0, 23).map((opt) => (
                            <option key={opt.hour} value={opt.hour}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <span style={{ fontSize: 12, color: "#666" }}>to</span>
                        <select
                          className="mo-input"
                          style={{ width: "auto", padding: "6px 8px", fontSize: 13 }}
                          value={range.end}
                          onChange={(e) => {
                            const end = Number(e.target.value);
                            const start = range.start >= end ? Math.max(0, end - 1) : range.start;
                            setDateHourRanges((prev) => ({
                              ...prev,
                              [iso]: { start, end },
                            }));
                            setDateTimes((prev) => ({
                              ...prev,
                              [iso]: `${formatHourLabel(start)}–${formatHourLabel(end)}`,
                            }));
                          }}
                        >
                          {HOUR_OPTIONS.slice(1).map((opt) => (
                            <option key={opt.hour} value={opt.hour}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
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
                        · Call or book to confirm availability
                      </div>
                    </div>
                    <a
                      href={`tel:${phone.replace(/[^0-9]/g, "")}`}
                      className={`mo-btn ${booked ? "mo-btn-secondary" : "mo-btn-primary"}`}
                      style={{ textDecoration: "none", textAlign: "center" }}
                    >
                      {booked ? "Booked" : "Book Pickup"}
                    </a>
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
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        {(originalPhotos[item.id] || item.image_url) && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.image_url || originalPhotos[item.id]}
                            alt={item.name}
                            style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 8, flexShrink: 0 }}
                          />
                        )}
                        <div>
                        <strong>{item.name}{(item.quantity ?? 1) > 1 ? ` ×${item.quantity}` : ""}</strong>
                        <div className="mo-muted">{item.category} · Junk Pickup</div>
                        </div>
                      </div>
                      <span className="mo-tag">Queued</span>
                    </li>
                  ))}
              </ul>
            )}
          </div>

          <div className="mo-panel">
            <h2 className="mo-h2">4. Donate to Harborlight Project</h2>
            <p className="mo-muted" style={{ marginBottom: 12 }}>
              {items.filter((i) => i.disposition === "donate").length} items marked for donation
              {items.filter((i) => i.disposition === "donate").length > 0
                ? ` · Est. $${items
                    .filter((i) => i.disposition === "donate")
                    .reduce((sum, i) => sum + (Number(i.estimated_value) || 0), 0)} tax-deductible value`
                : "."}
            </p>
            {items.filter((i) => i.disposition === "donate").length > 0 && (
              <>
                <ul className="mo-list" style={{ marginBottom: 12 }}>
                  {items
                    .filter((i) => i.disposition === "donate")
                    .map((item) => (
                      <li key={item.id} className="mo-list-row">
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          {(originalPhotos[item.id] || item.image_url) && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.image_url || originalPhotos[item.id]}
                              alt={item.name}
                              style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 8, flexShrink: 0 }}
                            />
                          )}
                          <div>
                          <strong>{item.name}{(item.quantity ?? 1) > 1 ? ` ×${item.quantity}` : ""}</strong>
                          <div className="mo-muted">
                            {item.category} · Est. ${item.estimated_value}
                          </div>
                          </div>
                        </div>
                        <span className="mo-tag">Harborlight</span>
                      </li>
                    ))}
                </ul>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className={`mo-btn mo-btn-primary${harborLoading ? " is-loading" : ""}`}
                    disabled={harborLoading}
                    onClick={async () => {
                      setHarborLoading(true);
                      try {
                        const donateItems = items.filter((i) => i.disposition === "donate");
                        await fetch("/api/harbor-light", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            propertyAddress: address,
                            sellerName: fullName,
                            sellerEmail: email,
                            sellerPhone: phone || localStorage.getItem("movingon_user_phone") || "",
                            preferredDates: selectedDates,
                            items: donateItems.map((i) => ({
                              id: i.id,
                              name: i.name,
                              category: i.category,
                              condition: i.condition,
                              estimatedValue: i.estimated_value,
                            })),
                          }),
                        });
                        alert("Harborlight Project pickup requested!");
                      } finally {
                        setHarborLoading(false);
                      }
                    }}
                  >
                    {harborLoading ? "Scheduling..." : "Schedule Harborlight Pickup"}
                  </button>
                  <button
                    type="button"
                    className="mo-btn mo-btn-secondary"
                    onClick={() => handleDownloadDispositionPdf("donate")}
                  >
                    Download Tax Receipt PDF
                  </button>
                </div>
              </>
            )}
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid #e5e5e5", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span className="mo-muted" style={{ fontSize: 13 }}>
                <strong>Zero-Waste Estate Mode:</strong> Auto-donate unsold items after
              </span>
              <div className="mo-seg" style={{ width: "auto" }}>
                {([0, 7, 14] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    className={`mo-seg-btn ${autoDonateDays === days ? "active" : ""}`}
                    onClick={() => {
                      setAutoDonateDays(days);
                      localStorage.setItem("movingon_auto_donate_days", String(days));
                    }}
                  >
                    {days === 0 ? "Off" : `${days}d`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mo-panel">
            <h2 className="mo-h2">Your Reference Lists (PDF)</h2>
            <p className="mo-muted" style={{ marginBottom: 12 }}>
              Download your Keep, Sell, Donate, and Junk Pickup lists anytime to reference your decisions later.
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="mo-btn mo-btn-secondary"
                style={{ flex: 1, minWidth: 160, lineHeight: 1.3, textAlign: "center" }}
                onClick={() => handleDownloadDispositionPdf("keep")}
              >
                Download Keep Items<br />PDF
              </button>
              <button
                type="button"
                className="mo-btn mo-btn-secondary"
                style={{ flex: 1, minWidth: 160, lineHeight: 1.3, textAlign: "center" }}
                onClick={() => handleDownloadDispositionPdf("sell")}
              >
                Download Sell Items<br />PDF
              </button>
              <button
                type="button"
                className="mo-btn mo-btn-secondary"
                style={{ flex: 1, minWidth: 160, lineHeight: 1.3, textAlign: "center" }}
                onClick={() => handleDownloadDispositionPdf("donate")}
              >
                Download Donate List<br />PDF
              </button>
              <button
                type="button"
                className="mo-btn mo-btn-secondary"
                style={{ flex: 1, minWidth: 160, lineHeight: 1.3, textAlign: "center" }}
                onClick={() => handleDownloadDispositionPdf("remove")}
              >
                Download Junk Pickup<br />PDF
              </button>
            </div>
          </div>

          {confirmedPickups.length > 0 && (
            <div className="mo-panel" style={{ borderColor: "#16a34a" }}>
              <h2 className="mo-h2">Confirmed Pickups ({confirmedPickups.length})</h2>
              <p className="mo-muted" style={{ marginBottom: 10 }}>
                Buyers who confirmed a pickup window — you will be notified via email/SMS.
              </p>
              <ul className="mo-list">
                {confirmedPickups.map((p) => (
                  <li key={p.id} className="mo-list-row">
                    <div>
                      <strong>{p.itemName}</strong>
                      <div className="mo-muted">
                        Pickup: <strong>{p.confirmedDate}</strong>
                        {p.price ? ` · $${roundToNearest5(p.price)}` : ""}
                      </div>
                    </div>
                    <span className="mo-tag">Confirmed</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mo-panel">
            <div className="mo-panel-head">
              <div>
                <h2 className="mo-h2">4. AI Marketplace Auto-Responder (Test Example)</h2>
                <p className="mo-muted">
                  Preview how MovingOn replies to buyers using your selected pickup dates ({selectedDates.join(", ") || "none selected"}).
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
                    .slice(0, 3)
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
        );
      })()}

      <style jsx global>{`
        body {
          margin: 0;
          background: #f7f7f5;
          color: #111111;
          font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
          -webkit-font-smoothing: antialiased;
        }
        .mo-app {
          min-height: 100vh;
          background: #f7f7f5;
          padding-bottom: 40px;
        }
        .mo-header {
          position: sticky;
          top: 0;
          z-index: 30;
          background: rgba(255, 255, 255, 0.88);
          backdrop-filter: blur(14px);
          border-bottom: 1px solid rgba(0, 0, 0, 0.06);
          padding: 14px 20px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
        }
        .mo-brand {
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.16em;
          color: #111111;
          margin-right: 12px;
        }
        .mo-prop {
          font-size: 13px;
          color: #71717a;
        }
        .mo-steps {
          display: flex;
          gap: 6px;
          background: #f2f2f0;
          padding: 4px;
          border-radius: 999px;
        }
        .mo-step {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          background: transparent;
          border: none;
          color: #666666;
          padding: 7px 14px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.16s ease;
          -webkit-appearance: none;
        }
        .mo-step:hover:not(.active) {
          color: #111111;
          background: rgba(0, 0, 0, 0.04);
        }
        .mo-step-num {
          width: 18px;
          height: 18px;
          border-radius: 50%;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 11px;
          font-weight: 700;
          background: rgba(0, 0, 0, 0.08);
          color: #3f3f46;
        }
        .mo-step.active {
          background: #111111;
          color: #ffffff;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
        }
        .mo-step.active .mo-step-num {
          background: rgba(255, 255, 255, 0.22);
          color: #ffffff;
        }
        .mo-desktop-nav {
          max-width: 820px;
          margin: 14px auto -4px;
          padding: 0 14px;
          display: none;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        .mo-desktop-only {
          display: none;
        }
        @media (min-width: 720px) {
          .mo-desktop-nav,
          .mo-desktop-only {
            display: flex;
          }
        }
        .mo-main {
          max-width: 820px;
          margin: 18px auto;
          padding: 0 14px;
          display: grid;
          gap: 16px;
        }
        .mo-panel {
          background: #ffffff;
          border: 1px solid rgba(0, 0, 0, 0.06);
          border-radius: 22px;
          padding: 20px;
          box-shadow: 0 2px 14px rgba(0, 0, 0, 0.03);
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
          font-weight: 700;
          letter-spacing: -0.015em;
          color: #111111;
        }
        .mo-muted {
          margin: 0;
          font-size: 13px;
          color: #71717a;
        }
        .mo-camera-box {
          position: relative;
          background: #111111;
          border-radius: 22px;
          overflow: hidden;
          width: 100%;
          height: 44vh;
          min-height: 260px;
          max-height: 460px;
          box-shadow: 0 8px 28px rgba(0, 0, 0, 0.1);
        }
        .mo-video {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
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
          background: rgba(17, 17, 17, 0.85);
          color: #ffffff;
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.08em;
          padding: 6px 12px;
          border-radius: 999px;
        }
        .mo-cam-note {
          background: rgba(255, 255, 255, 0.92);
          color: #111111;
          font-size: 12px;
          padding: 5px 12px;
          border-radius: 999px;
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
          border: 1px solid #ecece9;
          border-radius: 16px;
          background: #ffffff;
          flex-wrap: wrap;
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }
        .mo-tag {
          font-size: 12px;
          font-weight: 600;
          color: #27272a;
          background: #f2f2f0;
          padding: 5px 11px;
          border-radius: 999px;
        }
        .mo-seg {
          display: inline-flex;
          padding: 3px;
          border-radius: 999px;
          background: #f2f2f0;
          gap: 2px;
        }
        .mo-seg-btn {
          border: none;
          background: transparent;
          color: #666666;
          padding: 6px 13px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.15s ease;
          -webkit-appearance: none;
        }
        .mo-seg-btn.active {
          background: #111111;
          color: #ffffff;
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.12);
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
          background: #111111;
          color: #ffffff;
          padding: 6px 13px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 600;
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
          padding: 8px 12px;
          border: 1px solid #e4e4e2;
          border-radius: 12px;
          font-size: 13px;
          background: #ffffff;
          color: #111111;
        }
        .mo-mp-bar {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          align-items: center;
          margin-bottom: 14px;
          padding-bottom: 14px;
          border-bottom: 1px solid #ecece9;
        }
        .mo-mp-btn {
          padding: 7px 14px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          border: 1px solid #e4e4e2;
          background: #ffffff;
          color: #111111;
          transition: all 0.15s ease;
          -webkit-appearance: none;
        }
        .mo-mp-btn.connected {
          background: #111111;
          color: #ffffff;
          border-color: #111111;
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
          color: #71717a;
          padding-bottom: 4px;
        }
        .mo-cal-day {
          padding: 11px 0;
          border-radius: 12px;
          border: 1px solid #ecece9;
          background: #fafaf9;
          color: #111111;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          text-align: center;
          transition: all 0.15s ease;
          -webkit-appearance: none;
        }
        .mo-cal-day:hover {
          border-color: #111111;
        }
        .mo-cal-day.active {
          background: #111111;
          color: #ffffff;
          border-color: #111111;
          font-weight: 600;
        }
        .mo-modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.55);
          backdrop-filter: blur(6px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 16px;
          z-index: 50;
        }
        .mo-modal {
          background: #ffffff;
          border-radius: 22px;
          padding: 26px;
          max-width: 400px;
          width: 100%;
          border: 1px solid rgba(0, 0, 0, 0.06);
          box-shadow: 0 20px 50px rgba(0, 0, 0, 0.18);
        }
        .mo-modal-actions {
          display: flex;
          gap: 10px;
          margin-top: 20px;
        }
        .mo-btn {
          padding: 9px 18px;
          border-radius: 999px;
          font-size: 13px;
          font-weight: 600;
          letter-spacing: -0.01em;
          cursor: pointer;
          background: #ffffff;
          color: #111111;
          border: 1px solid #e2e2df;
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
          transition: transform 0.12s ease, background 0.15s ease, border-color 0.15s ease;
          -webkit-appearance: none;
        }
        .mo-btn:active:not(:disabled) {
          transform: scale(0.97);
        }
        .mo-btn:disabled {
          opacity: 0.45;
          cursor: default;
        }
        .mo-btn.is-loading:disabled {
          opacity: 0.8;
        }
        .mo-btn.is-loading::before {
          content: "";
          display: inline-block;
          width: 12px;
          height: 12px;
          margin-right: 8px;
          vertical-align: -2px;
          border: 2px solid currentColor;
          border-right-color: transparent;
          border-radius: 50%;
          animation: mo-spin 0.7s linear infinite;
        }
        @keyframes mo-spin {
          to {
            transform: rotate(360deg);
          }
        }
        .mo-btn-primary {
          background: #111111;
          color: #ffffff;
          border-color: #111111;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.14);
        }
        .mo-btn-secondary {
          background: #f2f2f0;
          color: #111111;
          border-color: transparent;
          box-shadow: none;
        }
        .mo-input {
          padding: 10px 14px;
          border: 1px solid #e2e2df;
          border-radius: 14px;
          font-size: 16px;
          background: #ffffff;
          color: #111111;
          outline: none;
        }
        .mo-input:focus {
          border-color: #111111;
        }
        .mo-error {
          max-width: 820px;
          margin: 16px auto 0;
          background: #ffffff;
          border: 1px solid #fca5a5;
          color: #991b1b;
          padding: 10px 16px;
          border-radius: 14px;
          font-size: 13px;
        }
      `}</style>
    </div>
  );
}
