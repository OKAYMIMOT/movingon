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
let injectedJobId = null;

function startNextJob() {
  if (jobWatchdog) {
    clearTimeout(jobWatchdog);
    jobWatchdog = null;
  }
  if (jobQueue.length === 0) {
    activeJob = null;
    injectedJobId = null;
    // Automatically return focus to the MovingOn tab once all listings are published
    if (movingOnTabId !== null) {
      chrome.tabs.update(movingOnTabId, { active: true }).catch(() => {});
    }
    return;
  }

  activeJob = jobQueue.shift();
  injectedJobId = null;
  const targetUrl =
    MARKETPLACE_URLS[activeJob.platform] || MARKETPLACE_URLS["Facebook Marketplace"];

  const onTabReady = (tab) => {
    if (!tab?.id) {
      startNextJob();
      return;
    }
    activeTabId = tab.id;
    // Generous 90s watchdog so slow FB uploads never get cut off mid-publish
    jobWatchdog = setTimeout(() => {
      startNextJob();
    }, 90_000);
  };

  // Reuse the SAME single tab for every listing instead of opening multiple tabs
  if (activeTabId !== null) {
    chrome.tabs.get(activeTabId, (existingTab) => {
      if (chrome.runtime.lastError || !existingTab) {
        activeTabId = null;
        chrome.tabs.create({ url: targetUrl, active: true }, onTabReady);
      } else {
        chrome.tabs.update(activeTabId, { url: targetUrl, active: true }, onTabReady);
      }
    });
  } else {
    chrome.tabs.create({ url: targetUrl, active: true }, onTabReady);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "START_AUTO_POST_BATCH" && Array.isArray(msg.listings)) {
    if (sender?.tab?.id) {
      movingOnTabId = sender.tab.id;
    }
    const batchTs = Date.now();
    const listings = msg.listings.map((item, idx) => ({
      ...item,
      jobId: `${batchTs}-${idx}`,
      batchIndex: idx + 1,
      batchTotal: msg.listings.length,
      autoSubmit: true,
    }));
    chrome.storage.local.set({
      movingon_last_batch_count: listings.length,
      movingon_last_batch_at: batchTs,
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
    if (tabId && tabId === activeTabId && msg.jobId === activeJob?.jobId) {
      setTimeout(() => startNextJob(), 600);
    }
    sendResponse({ ok: true });
    return true;
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete") return;
  if (tabId === unlistTabId && unlistTitles.length > 0) {
    chrome.scripting
      .executeScript({ target: { tabId }, files: ["unlist.js"] })
      .catch((err) => console.warn("MovingOn Unlist inject error:", err));
    return;
  }
  if (tabId !== activeTabId || !activeJob) return;

  const url = tab?.url || "";
  const isAuthPage =
    url.includes("/login") ||
    url.includes("login.php") ||
    url.includes("/checkpoint") ||
    url.includes("/two_step_verification");

  if (isAuthPage) {
    // Pause watchdog while user logs in; do not mark job as injected
    if (jobWatchdog) {
      clearTimeout(jobWatchdog);
      jobWatchdog = null;
    }
    return;
  }

  // If Facebook redirected to home/feed after login, send tab back to Marketplace create page
  const targetUrl =
    MARKETPLACE_URLS[activeJob.platform] || MARKETPLACE_URLS["Facebook Marketplace"];
  if (
    activeJob.platform === "Facebook Marketplace" &&
    url.includes("facebook.com") &&
    !url.includes("/marketplace/create")
  ) {
    chrome.tabs.update(tabId, { url: targetUrl }).catch(() => {});
    return;
  }

  // Only inject ONCE per jobId so SPA updates never double-run autofill
  if (injectedJobId === activeJob.jobId) return;
  injectedJobId = activeJob.jobId;

  // Restart watchdog now that we're actually on the create-listing page
  if (jobWatchdog) clearTimeout(jobWatchdog);
  jobWatchdog = setTimeout(() => {
    startNextJob();
  }, 90_000);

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
    injectedJobId = null;
    if (jobQueue.length > 0) {
      startNextJob();
    }
  }
});
