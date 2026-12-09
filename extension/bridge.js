// Bridge between MovingOn web app and MovingOn Chrome Extension
document.documentElement.setAttribute("data-movingon-extension", "1.0.0");
window.postMessage({ type: "MOVINGON_EXTENSION_READY", version: "1.0.0" }, "*");

window.addEventListener("message", (event) => {
  if (event.source !== window || !event.data) return;

  if (event.data.type === "MOVINGON_PING_EXTENSION") {
    document.documentElement.setAttribute("data-movingon-extension", "1.0.0");
    window.postMessage({ type: "MOVINGON_EXTENSION_READY", version: "1.0.0" }, "*");
    return;
  }

  if (event.data.type === "MOVINGON_UNLIST_LISTINGS" && Array.isArray(event.data.titles)) {
    chrome.runtime.sendMessage(
      {
        type: "START_UNLIST_BATCH",
        titles: event.data.titles,
      },
      (response) => {
        window.postMessage(
          {
            type: "MOVINGON_UNLIST_LISTINGS_ACK",
            ok: Boolean(response?.ok),
          },
          "*"
        );
      }
    );
    return;
  }

  if (event.data.type === "MOVINGON_POST_LISTINGS" && Array.isArray(event.data.listings)) {
    chrome.runtime.sendMessage(
      {
        type: "START_AUTO_POST_BATCH",
        listings: event.data.listings,
        autoSubmit: Boolean(event.data.autoSubmit),
      },
      (response) => {
        window.postMessage(
          {
            type: "MOVINGON_POST_LISTINGS_ACK",
            ok: Boolean(response?.ok),
            count: response?.count ?? 0,
          },
          "*"
        );
      }
    );
  }
});
