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

function syncMovingOnSessionToExtension() {
  try {
    const token = window.localStorage.getItem("movingon_auth_token") || "";
    if (token && token !== "demo-token") {
      safeSendMessage({ type: "SYNC_AUTH_TOKEN", token });
    }
    const publishedRaw = window.localStorage.getItem("movingon_published_listings");
    const datesRaw = window.localStorage.getItem("movingon_selected_dates");
    const dateTimesRaw = window.localStorage.getItem("movingon_date_times");
    const propRaw = window.localStorage.getItem("movingon_active_property");
    const published = publishedRaw ? JSON.parse(publishedRaw) : null;
    const selectedDates = datesRaw ? JSON.parse(datesRaw) : null;
    const dateTimes = dateTimesRaw ? JSON.parse(dateTimesRaw) : null;
    const activeProp = propRaw ? JSON.parse(propRaw) : null;
    const propertyAddress =
      typeof activeProp?.address === "string" ? activeProp.address.trim() : "";
    const hasListings = Array.isArray(published) && published.length > 0;
    if (hasListings || propertyAddress || (Array.isArray(selectedDates) && selectedDates.length > 0)) {
      safeSendMessage({
        type: "SYNC_AI_SELLER_CONTEXT",
        listings: hasListings
          ? published
              .map((l) => ({
                title: l.title || l.name || "",
                price: Number(l.price || l.estimated_value || 0),
                condition: l.condition || "good",
                description: l.description || "",
              }))
              .filter((l) => l.title)
          : [],
        selectedDates: Array.isArray(selectedDates) ? selectedDates : [],
        dateTimes: dateTimes && typeof dateTimes === "object" ? dateTimes : {},
        propertyAddress,
      });
    }
  } catch {
    // ignore storage parse errors
  }
}

syncMovingOnSessionToExtension();
window.addEventListener("storage", () => syncMovingOnSessionToExtension());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") syncMovingOnSessionToExtension();
});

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
