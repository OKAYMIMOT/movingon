const MARKETPLACE_URLS = {
  "Facebook Marketplace": "https://www.facebook.com/marketplace/create/item",
  "Craigslist": "https://post.craigslist.org/",
  "OfferUp": "https://offerup.com/post",
  "Mercari": "https://www.mercari.com/sell/",
  "Poshmark": "https://poshmark.com/create-listing",
  "Nextdoor": "https://nextdoor.com/for_sale_and_free/",
  "eBay": "https://www.ebay.com/sl/sell",
};

let jobQueue = [];
let activeTabId = null;
let activeJob = null;
let jobWatchdog = null;
let movingOnTabId = null;
let unlistTabId = null;
let unlistTitles = [];

function startNextJob() {
  if (jobWatchdog) {
    clearTimeout(jobWatchdog);
    jobWatchdog = null;
  }
  if (jobQueue.length === 0) {
    activeTabId = null;
    activeJob = null;
    // Automatically return focus to the MovingOn tab once all listings are published
    if (movingOnTabId !== null) {
      chrome.tabs.update(movingOnTabId, { active: true }).catch(() => {});
    }
    return;
  }
  activeJob = jobQueue.shift();
  const targetUrl =
    MARKETPLACE_URLS[activeJob.platform] || MARKETPLACE_URLS["Facebook Marketplace"];

  chrome.tabs.create({ url: targetUrl, active: true }, (tab) => {
    if (!tab?.id) {
      startNextJob();
      return;
    }
    activeTabId = tab.id;
    // Safety watchdog: if a single listing takes >55s, advance to the next one
    jobWatchdog = setTimeout(() => {
      startNextJob();
    }, 55_000);
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "START_AUTO_POST_BATCH" && Array.isArray(msg.listings)) {
    if (sender?.tab?.id) {
      movingOnTabId = sender.tab.id;
    }
    const listings = msg.listings.map((item, idx) => ({
      ...item,
      batchIndex: idx + 1,
      batchTotal: msg.listings.length,
      autoSubmit: true,
    }));
    chrome.storage.local.set({
      movingon_last_batch_count: listings.length,
      movingon_last_batch_at: Date.now(),
    });
    jobQueue = listings;
    startNextJob();
    sendResponse({ ok: true, count: listings.length });
    return true;
  }

  if (msg?.type === "GET_JOB_FOR_TAB") {
    const tabId = sender?.tab?.id;
    const job = tabId && tabId === activeTabId ? activeJob : null;
    sendResponse({ job });
    return true;
  }

  if (msg?.type === "START_UNLIST_BATCH" && Array.isArray(msg.titles)) {
    unlistTitles = msg.titles;
    chrome.tabs.create(
      { url: "https://www.facebook.com/marketplace/you/selling", active: true },
      (tab) => {
        if (tab?.id) unlistTabId = tab.id;
      }
    );
    sendResponse({ ok: true });
    return true;
  }

  if (msg?.type === "GET_UNLIST_JOB") {
    const tabId = sender?.tab?.id;
    const titles = tabId && tabId === unlistTabId ? unlistTitles : [];
    sendResponse({ titles });
    return true;
  }

  if (msg?.type === "JOB_PUBLISHED") {
    const tabId = sender?.tab?.id;
    if (tabId && tabId === activeTabId) {
      // Advance sequentially to the next item in the batch
      setTimeout(() => startNextJob(), 1500);
    }
    sendResponse({ ok: true });
    return true;
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== "complete") return;
  if (tabId === unlistTabId && unlistTitles.length > 0) {
    chrome.scripting
      .executeScript({ target: { tabId }, files: ["unlist.js"] })
      .catch((err) => console.warn("MovingOn Unlist inject error:", err));
    return;
  }
  if (tabId !== activeTabId || !activeJob) return;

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
  if (tabId === activeTabId) {
    activeTabId = null;
    activeJob = null;
    if (jobQueue.length > 0) {
      startNextJob();
    }
  }
});
