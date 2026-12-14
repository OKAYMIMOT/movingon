// Bridge between MovingOn web app and MovingOn Chrome Extension
document.documentElement.setAttribute("data-movingon-extension", "1.0.0");
window.postMessage({ type: "MOVINGON_EXTENSION_READY", version: "1.0.0" }, window.location.origin);

function safeSendMessage(payload, onResponse) {
  if (typeof chrome === "undefined" || !chrome.runtime?.id || typeof chrome.runtime.sendMessage !== "function") {
    onResponse?.(null);
    return;
  }
  try {
    chrome.runtime.sendMessage(payload, (response) => {
      if (chrome.runtime?.lastError) {
        onResponse?.(null);
        return;
      }
      onResponse?.(response);
    });
  } catch {
    onResponse?.(null);
  }
}

let lastSyncedFingerprint = "";

function extractMovingOnListingsFromStorage() {
  const seen = new Set();
  const out = [];
  const add = (title, price, condition, description) => {
    const t = String(title || "").trim();
    if (!t) return;
    const key = t.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      title: t,
      price: Number(price || 0),
      condition: condition || "good",
      description: description || "",
    });
  };

  try {
    const published = JSON.parse(window.localStorage.getItem("movingon_published_listings") || "[]");
    if (Array.isArray(published)) {
      for (const l of published) {
        add(l?.title || l?.name, l?.price || l?.estimated_value, l?.condition, l?.description);
      }
    }
  } catch {
    // ignore
  }

  try {
    const polished = JSON.parse(window.localStorage.getItem("movingon_polished_listings") || "{}");
    if (polished && typeof polished === "object" && !Array.isArray(polished)) {
      for (const l of Object.values(polished)) {
        add(l?.title || l?.name, l?.price || l?.estimated_value, l?.condition, l?.description);
      }
    }
  } catch {
    // ignore
  }

  if (out.length === 0) {
    try {
      const saved = JSON.parse(window.localStorage.getItem("movingon_saved_items") || "[]");
      if (Array.isArray(saved)) {
        for (const it of saved) {
          if (it?.disposition && it.disposition !== "sell") continue;
          add(it?.name || it?.title, it?.estimated_value || it?.price, it?.condition, it?.description);
        }
      }
    } catch {
      // ignore
    }
  }

  return out;
}

function syncMovingOnSessionToExtension(force = false) {
  try {
    const token = (window.localStorage.getItem("movingon_auth_token") || "").trim();
    if (token && token !== "demo-token") {
      safeSendMessage({ type: "SYNC_AUTH_TOKEN", token });
    }
    const listings = extractMovingOnListingsFromStorage();
    const datesRaw = window.localStorage.getItem("movingon_selected_dates");
    const dateTimesRaw = window.localStorage.getItem("movingon_date_times");
    const propRaw = window.localStorage.getItem("movingon_active_property");
    const selectedDates = datesRaw ? JSON.parse(datesRaw) : [];
    const dateTimes = dateTimesRaw ? JSON.parse(dateTimesRaw) : {};
    const activeProp = propRaw ? JSON.parse(propRaw) : null;
    const propertyAddress =
      typeof activeProp?.address === "string" ? activeProp.address.trim() : "";

    const payload = {
      type: "SYNC_AI_SELLER_CONTEXT",
      listings,
      selectedDates: Array.isArray(selectedDates) ? selectedDates : [],
      dateTimes: dateTimes && typeof dateTimes === "object" ? dateTimes : {},
      propertyAddress,
      propertyId: activeProp?.id || null,
    };

    if (listings.length > 0 || propertyAddress || payload.selectedDates.length > 0) {
      const fp = JSON.stringify(payload);
      if (force || fp !== lastSyncedFingerprint) {
        lastSyncedFingerprint = fp;
        safeSendMessage(payload);
      }
    }
  } catch {
    // ignore storage parse errors
  }
}

syncMovingOnSessionToExtension(true);
window.addEventListener("DOMContentLoaded", () => syncMovingOnSessionToExtension(true));
window.addEventListener("load", () => syncMovingOnSessionToExtension(true));
window.addEventListener("storage", () => syncMovingOnSessionToExtension(true));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") syncMovingOnSessionToExtension(true);
});
setInterval(() => syncMovingOnSessionToExtension(false), 3000);

window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== window.location.origin || !event.data) return;

  if (event.data.type === "MOVINGON_PING_EXTENSION") {
    if (typeof chrome !== "undefined" && chrome.runtime?.id) {
      document.documentElement.setAttribute("data-movingon-extension", "1.0.0");
      window.postMessage({ type: "MOVINGON_EXTENSION_READY", version: "1.0.0" }, window.location.origin);
      syncMovingOnSessionToExtension();
    }
    return;
  }

  if (event.data.type === "MOVINGON_UNLIST_LISTINGS" && Array.isArray(event.data.titles)) {
    safeSendMessage(
      {
        type: "START_UNLIST_BATCH",
        titles: event.data.titles,
        unlistAll: Boolean(event.data.unlistAll),
      },
      (response) => {
        window.postMessage(
          {
            type: "MOVINGON_UNLIST_LISTINGS_ACK",
            ok: Boolean(response?.ok),
          },
          window.location.origin
        );
      }
    );
    return;
  }

  if (event.data.type === "MOVINGON_POST_LISTINGS" && Array.isArray(event.data.listings)) {
    syncMovingOnSessionToExtension();
    safeSendMessage(
      {
        type: "START_AUTO_POST_BATCH",
        listings: event.data.listings,
        autoSubmit: Boolean(event.data.autoSubmit),
        selectedDates: Array.isArray(event.data.selectedDates) ? event.data.selectedDates : [],
        dateTimes: event.data.dateTimes && typeof event.data.dateTimes === "object" ? event.data.dateTimes : {},
        propertyAddress: typeof event.data.propertyAddress === "string" ? event.data.propertyAddress : "",
      },
      (response) => {
        window.postMessage(
          {
            type: "MOVINGON_POST_LISTINGS_ACK",
            ok: Boolean(response?.ok),
            count: response?.count ?? 0,
          },
          window.location.origin
        );
      }
    );
  }
});

// Forward real-time buyer messages from extension background to MovingOn web app
if (typeof chrome !== "undefined" && chrome.runtime?.onMessage?.addListener) {
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "BUYER_MESSAGE_SYNC") {
      window.postMessage(
        {
          type: "MOVINGON_BUYER_MESSAGE",
          itemName: msg.itemName,
          buyerMessage: msg.buyerMessage,
        },
        window.location.origin
      );
    }
  });
}
