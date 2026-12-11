chrome.storage.local.get(
  ["movingon_last_batch_count", "movingon_ai_seller_enabled", "movingon_ai_seller_stats"],
  (data) => {
    const el = document.getElementById("status");
    if (el && data.movingon_last_batch_count) {
      el.textContent = `Ready · Last auto-post batch: ${data.movingon_last_batch_count} listings`;
    }

    const toggle = document.getElementById("aiSellerToggle");
    const statsEl = document.getElementById("aiSellerStats");
    const enabled = data.movingon_ai_seller_enabled !== false;
    if (toggle) {
      toggle.checked = enabled;
      toggle.addEventListener("change", () => {
        chrome.storage.local.set({ movingon_ai_seller_enabled: toggle.checked });
        if (statsEl) {
          const count = data.movingon_ai_seller_stats?.repliesSent || 0;
          statsEl.textContent = toggle.checked
            ? `Watching Marketplace Inbox · ${count} replies sent`
            : `Paused · ${count} replies sent`;
        }
      });
    }

    if (statsEl) {
      const count = data.movingon_ai_seller_stats?.repliesSent || 0;
      const err = data.movingon_ai_seller_stats?.lastError;
      if (err) {
        statsEl.textContent = `Last error: ${err.slice(0, 60)}`;
      } else {
        statsEl.textContent = enabled
          ? `Watching Marketplace Inbox · ${count} replies sent`
          : `Paused · ${count} replies sent`;
      }
    }
  }
);

document.getElementById("openInbox")?.addEventListener("click", () => {
  chrome.tabs.create({ url: "https://www.facebook.com/marketplace/inbox/" });
});

document.getElementById("openApp")?.addEventListener("click", () => {
  chrome.tabs.create({ url: "https://movingon-nine.vercel.app/portal" });
});
