const MARKETPLACE_URLS = {
  "Facebook Marketplace": "https://www.facebook.com/marketplace/create/item",
  "Craigslist": "https://post.craigslist.org/",
  "OfferUp": "https://offerup.com/post",
  "Mercari": "https://www.mercari.com/sell/",
  "Poshmark": "https://poshmark.com/create-listing",
  "Nextdoor": "https://nextdoor.com/for_sale_and_free/",
  "eBay": "https://www.ebay.com/sl/sell",
};

const pendingTabJobs = new Map();

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "START_AUTO_POST_BATCH" && Array.isArray(msg.listings)) {
    const listings = msg.listings;
    const autoSubmit = Boolean(msg.autoSubmit);
    chrome.storage.local.set({
      movingon_last_batch_count: listings.length,
      movingon_last_batch_at: Date.now(),
    });

    // Open each listing tab staggered slightly so Chrome stays responsive
    listings.forEach((job, idx) => {
      const targetUrl =
        MARKETPLACE_URLS[job.platform] || MARKETPLACE_URLS["Facebook Marketplace"];
      setTimeout(() => {
        chrome.tabs.create({ url: targetUrl, active: idx === 0 }, (tab) => {
          if (tab?.id) {
            pendingTabJobs.set(tab.id, { ...job, autoSubmit });
          }
        });
      }, idx * 900);
    });

    sendResponse({ ok: true, count: listings.length });
    return true;
  }

  if (msg?.type === "GET_JOB_FOR_TAB") {
    const tabId = _sender?.tab?.id;
    const job = tabId ? pendingTabJobs.get(tabId) || null : null;
    sendResponse({ job });
    return true;
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== "complete") return;
  const job = pendingTabJobs.get(tabId);
  if (!job) return;

  chrome.scripting
    .executeScript({
      target: { tabId },
      files: ["autofill.js"],
    })
    .catch((err) => {
      console.warn("MovingOn Auto-Poster inject error:", err);
    });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  pendingTabJobs.delete(tabId);
});
