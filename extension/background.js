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
let unlistQueue = [];
let activeUnlistTitle = null;
let unlistAllMode = false;
let unlistTotal = 0;
let unlistIndex = 0;
let unlistWatchdog = null;
let startedUnlistKey = null;
let startedJobId = null;
let lastInjectAt = 0;

function savePostState() {
  chrome.storage.local.set({
    movingon_post_state: {
      jobQueue,
      activeTabId,
      activeJob,
      movingOnTabId,
    },
  });
}

async function restorePostStateIfNeeded() {
  if (activeJob || jobQueue.length > 0) return;
  const data = await chrome.storage.local.get("movingon_post_state");
  const st = data?.movingon_post_state;
  if (!st) return;
  if (Array.isArray(st.jobQueue)) jobQueue = st.jobQueue;
  if (st.activeTabId != null) activeTabId = st.activeTabId;
  if (st.activeJob) activeJob = st.activeJob;
  if (st.movingOnTabId != null && movingOnTabId === null) movingOnTabId = st.movingOnTabId;
}

function saveUnlistState() {
  chrome.storage.local.set({
    movingon_unlist_state: {
      unlistTabId,
      unlistQueue,
      activeUnlistTitle,
      unlistAllMode,
      unlistTotal,
      unlistIndex,
      movingOnTabId,
    },
  });
}

async function restoreUnlistStateIfNeeded() {
  if (activeUnlistTitle || unlistQueue.length > 0 || unlistAllMode) return;
  const data = await chrome.storage.local.get("movingon_unlist_state");
  const st = data?.movingon_unlist_state;
  if (!st) return;
  if (st.unlistTabId != null) unlistTabId = st.unlistTabId;
  if (Array.isArray(st.unlistQueue)) unlistQueue = st.unlistQueue;
  if (st.activeUnlistTitle) activeUnlistTitle = st.activeUnlistTitle;
  if (typeof st.unlistAllMode === "boolean") unlistAllMode = st.unlistAllMode;
  if (typeof st.unlistTotal === "number") unlistTotal = st.unlistTotal;
  if (typeof st.unlistIndex === "number") unlistIndex = st.unlistIndex;
  if (st.movingOnTabId != null && movingOnTabId === null) movingOnTabId = st.movingOnTabId;
}

function scheduleWatchdog(kind) {
  chrome.alarms.clear("movingon_watchdog", () => {
    chrome.alarms.create("movingon_watchdog", { delayInMinutes: 1 });
  });
  chrome.storage.local.set({ movingon_watchdog_kind: kind });
}

function clearWatchdog() {
  chrome.alarms.clear("movingon_watchdog");
  chrome.storage.local.remove("movingon_watchdog_kind");
}

// Keep a periodic 1-minute alarm to ping open Facebook Messages / Marketplace Inbox tabs
chrome.alarms.create("movingon_inbox_poll", { periodInMinutes: 1 });

const lastInboxReloadByTab = new Map();

function reinjectContentScripts() {
  // Re-inject bridge.js into already-open MovingOn tabs
  chrome.tabs.query(
    {
      url: [
        "https://www.movingonpantry.com/*",
        "https://movingonpantry.com/*",
        "https://movingon-nine.vercel.app/*",
        "https://*.vercel.app/*",
        "http://localhost:3000/*",
        "http://localhost:3001/*",
      ],
    },
    (tabs) => {
      for (const tab of tabs || []) {
        if (tab.id) {
          chrome.scripting
            .executeScript({ target: { tabId: tab.id }, files: ["bridge.js"] })
            .catch(() => {});
        }
      }
    }
  );
  // Re-inject messenger_responder.js into already-open Facebook / Messenger tabs
  // so the 24/7 AI Seller never disconnects after an extension reload or browser restart
  chrome.tabs.query(
    {
      url: [
        "https://www.facebook.com/messages/*",
        "https://www.facebook.com/marketplace/inbox*",
        "https://www.messenger.com/*",
      ],
    },
    (tabs) => {
      for (const tab of tabs || []) {
        if (!tab.id) continue;
        chrome.tabs.update(tab.id, { autoDiscardable: false }).catch(() => {});
        if (!tab.discarded) {
          chrome.scripting
            .executeScript({ target: { tabId: tab.id }, files: ["messenger_responder.js"] })
            .catch(() => {});
        }
      }
    }
  );
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("movingon_inbox_poll", { periodInMinutes: 1 });
  reinjectContentScripts();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create("movingon_inbox_poll", { periodInMinutes: 1 });
  reinjectContentScripts();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm?.name === "movingon_inbox_poll") {
    chrome.storage.local.get("movingon_ai_seller_enabled", (res) => {
      if (res?.movingon_ai_seller_enabled === false) return;
      chrome.tabs.query(
        {
          url: [
            "https://www.facebook.com/messages/*",
            "https://www.facebook.com/marketplace/inbox*",
            "https://www.messenger.com/*",
          ],
        },
        (tabs) => {
          const now = Date.now();
          for (const tab of tabs || []) {
            if (!tab.id) continue;
            // Prevent Chrome Memory Saver from discarding/freezing the 24/7 AI Seller tab
            chrome.tabs.update(tab.id, { autoDiscardable: false }).catch(() => {});
            if (tab.discarded) {
              lastInboxReloadByTab.set(tab.id, now);
              chrome.tabs.reload(tab.id).catch(() => {});
              continue;
            }
            chrome.tabs
              .sendMessage(tab.id, { type: "PING_AI_SELLER_CHECK" })
              .then((resp) => {
                // Facebook's /marketplace/inbox list does not always live-update new buyer threads
                // while sitting idle. Soft-reload every 2 minutes when idle & no popup is open.
                const isMarketplaceInbox = Boolean(
                  resp?.isMarketplaceInbox ||
                    (tab.url && tab.url.includes("/marketplace/inbox"))
                );
                if (
                  isMarketplaceInbox &&
                  resp?.ok &&
                  !resp.busy &&
                  !resp.hasOpenPopup &&
                  (resp.idleMs == null || resp.idleMs >= 60_000)
                ) {
                  const lastReload = lastInboxReloadByTab.get(tab.id) || 0;
                  if (now - lastReload >= 120_000) {
                    lastInboxReloadByTab.set(tab.id, now);
                    chrome.tabs.reload(tab.id).catch(() => {});
                  }
                }
              })
              .catch(() => {
                // Content script disconnected or missing -> auto-reinject without user refresh
                chrome.scripting
                  .executeScript({ target: { tabId: tab.id }, files: ["messenger_responder.js"] })
                  .catch(() => {});
              });
          }
        }
      );
    });
    return;
  }
  if (alarm?.name !== "movingon_watchdog") return;
  chrome.storage.local.get("movingon_watchdog_kind", (res) => {
    const kind = res?.movingon_watchdog_kind;
    if (kind === "post") {
      restorePostStateIfNeeded().then(() => {
        if (jobQueue.length > 0 || activeJob) {
          startNextJob();
        }
      });
    } else if (kind === "unlist") {
      restoreUnlistStateIfNeeded().then(() => {
        if (unlistAllMode || unlistQueue.length > 0) {
          startNextUnlistJob();
        }
      });
    }
  });
});

function startNextUnlistJob() {
  if (unlistWatchdog) {
    clearTimeout(unlistWatchdog);
    unlistWatchdog = null;
  }
  if (unlistAllMode) {
    activeUnlistTitle = "__UNLIST_ANY__";
    unlistIndex += 1;
    startedUnlistKey = null;
    saveUnlistState();
  } else {
    if (unlistQueue.length === 0) {
      activeUnlistTitle = null;
      startedUnlistKey = null;
      clearWatchdog();
      chrome.storage.local.remove("movingon_unlist_state");
      returnToMovingOnTab();
      return;
    }
    activeUnlistTitle = unlistQueue.shift();
    unlistIndex += 1;
    startedUnlistKey = null;
    saveUnlistState();
  }
  // Unique query param guarantees a full reload every single iteration
  const targetUrl = `https://www.facebook.com/marketplace/you/selling?mo_unlist=${unlistIndex}_${Date.now()}`;

  const onTabReady = (tab) => {
    if (!tab?.id) {
      startNextUnlistJob();
      return;
    }
    unlistTabId = tab.id;
    saveUnlistState();
    scheduleWatchdog("unlist");
    unlistWatchdog = setTimeout(() => {
      startNextUnlistJob();
    }, 45_000);
  };

  if (unlistTabId !== null) {
    chrome.tabs.get(unlistTabId, (existingTab) => {
      if (chrome.runtime.lastError || !existingTab) {
        unlistTabId = null;
        chrome.tabs.create({ url: targetUrl, active: true }, onTabReady);
      } else {
        chrome.tabs.update(unlistTabId, { url: targetUrl, active: true }, onTabReady);
      }
    });
  } else {
    chrome.tabs.create({ url: targetUrl, active: true }, onTabReady);
  }
}

function tryInjectAutofill(tabId, url) {
  if (tabId !== activeTabId || !activeJob) return;
  const safeUrl = url || "";
  const isAuthPage =
    safeUrl.includes("/login") ||
    safeUrl.includes("login.php") ||
    safeUrl.includes("/checkpoint") ||
    safeUrl.includes("/two_step_verification");

  if (isAuthPage) {
    if (jobWatchdog) {
      clearTimeout(jobWatchdog);
      jobWatchdog = null;
    }
    return;
  }

  const targetUrl =
    MARKETPLACE_URLS[activeJob.platform] || MARKETPLACE_URLS["Facebook Marketplace"];
  if (
    activeJob.platform === "Facebook Marketplace" &&
    safeUrl.includes("facebook.com") &&
    !safeUrl.includes("/marketplace/create")
  ) {
    // If autofill already ran on this job and FB navigated away (e.g. to /marketplace/you/selling),
    // the listing just finished publishing -> advance to next job (or return to MovingOn)!
    if (
      startedJobId === activeJob.jobId &&
      (safeUrl.includes("/marketplace/you/selling") || safeUrl.includes("/marketplace/item/"))
    ) {
      startNextJob(activeJob.jobId);
      return;
    }
    chrome.tabs.update(tabId, { url: targetUrl }).catch(() => {});
    return;
  }

  // Once autofill.js confirms it found the form (JOB_STARTED), never inject again for this job
  if (startedJobId === activeJob.jobId) return;
  // Throttle rapid duplicate injections within 800ms
  const now = Date.now();
  if (now - lastInjectAt < 800) return;
  lastInjectAt = now;

  const watchedJobId = activeJob.jobId;
  if (jobWatchdog) clearTimeout(jobWatchdog);
  jobWatchdog = setTimeout(() => {
    startNextJob(watchedJobId);
  }, 90_000);

  chrome.scripting
    .executeScript({
      target: { tabId },
      files: ["autofill.js"],
    })
    .catch((err) => {
      console.warn("MovingOn Auto-Poster inject error:", err);
    });
}

function returnToMovingOnTab() {
  const focusTab = (tab) => {
    if (!tab?.id) return;
    chrome.tabs.update(tab.id, { active: true }).catch(() => {});
    if (tab.windowId !== undefined) {
      chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
  };

  const findAndFocusByQuery = () => {
    chrome.tabs.query({}, (tabs) => {
      const match = (tabs || []).find(
        (t) =>
          t.url &&
          (t.url.includes("movingonpantry.com") ||
            t.url.includes("movingon-nine.vercel.app") ||
            t.url.includes("localhost:3000") ||
            t.url.includes("localhost:3001"))
      );
      if (match) focusTab(match);
    });
  };

  if (movingOnTabId !== null) {
    chrome.tabs.get(movingOnTabId, (tab) => {
      if (!chrome.runtime.lastError && tab) {
        focusTab(tab);
      } else {
        findAndFocusByQuery();
      }
    });
  } else {
    findAndFocusByQuery();
  }
}

function startNextJob(expectedJobId = null) {
  // Guard against double-advancing the same job (e.g. JOB_PUBLISHED timer + /marketplace/you/selling redirect)
  if (expectedJobId && activeJob?.jobId !== expectedJobId) {
    return;
  }
  if (jobWatchdog) {
    clearTimeout(jobWatchdog);
    jobWatchdog = null;
  }
  if (jobQueue.length === 0) {
    activeJob = null;
    startedJobId = null;
    clearWatchdog();
    chrome.storage.local.remove("movingon_post_state");
    // Automatically return focus to the MovingOn tab once all listings are published
    returnToMovingOnTab();
    return;
  }

  activeJob = jobQueue.shift();
  startedJobId = null;
  lastInjectAt = 0;
  savePostState();
  const baseUrl =
    MARKETPLACE_URLS[activeJob.platform] || MARKETPLACE_URLS["Facebook Marketplace"];
  // Unique query param guarantees Chrome ALWAYS performs a fresh page load for every listing
  const targetUrl =
    activeJob.platform === "Facebook Marketplace"
      ? `${baseUrl}?mo_job=${encodeURIComponent(activeJob.jobId)}`
      : baseUrl;

  const jobIdForTimer = activeJob.jobId;
  const onTabReady = (tab) => {
    if (!tab?.id) {
      startNextJob();
      return;
    }
    activeTabId = tab.id;
    savePostState();
    scheduleWatchdog("post");
    // Generous 90s watchdog so slow FB uploads never get cut off mid-publish
    jobWatchdog = setTimeout(() => {
      startNextJob(jobIdForTimer);
    }, 90_000);
    // Fallback check in case the tab already finished loading or used SPA navigation
    setTimeout(() => {
      if (!activeJob || activeJob.jobId !== jobIdForTimer || startedJobId === jobIdForTimer) return;
      chrome.tabs.get(tab.id, (t) => {
        if (chrome.runtime.lastError || !t) return;
        if (t.status === "complete") {
          tryInjectAutofill(t.id, t.url);
        }
      });
    }, 2200);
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
    // Respond immediately so the MovingOn portal never hits an ACK timeout during MV3 wake-up
    sendResponse({ ok: true, count: listings.length });
    chrome.storage.local.get("movingon_ai_seller_context", (prevRes) => {
      const prev = prevRes?.movingon_ai_seller_context || {};
      const nextDates =
        Array.isArray(msg.selectedDates) && msg.selectedDates.length > 0
          ? msg.selectedDates
          : prev.selectedDates || [];
      const nextDateTimes =
        msg.dateTimes && Object.keys(msg.dateTimes).length > 0
          ? msg.dateTimes
          : prev.dateTimes || {};
      const nextAddress =
        typeof msg.propertyAddress === "string" && msg.propertyAddress.trim()
          ? msg.propertyAddress.trim()
          : prev.propertyAddress || "";
      chrome.storage.local.set({
        movingon_last_batch_count: listings.length,
        movingon_last_batch_at: batchTs,
        movingon_ai_seller_context: {
          listings: listings.map((l) => ({
            title: l.title,
            price: l.price,
            condition: l.condition || "good",
            description: l.description || "",
          })),
          selectedDates: nextDates,
          dateTimes: nextDateTimes,
          propertyAddress: nextAddress,
          propertyId: prev.propertyId || null,
          updatedAt: batchTs,
        },
      });
    });
    jobQueue = listings;
    startNextJob();
    return true;
  }

  if (msg?.type === "GET_JOB_FOR_TAB") {
    const tabId = sender?.tab?.id;
    restorePostStateIfNeeded().then(() => {
      const job = tabId && tabId === activeTabId ? activeJob : null;
      sendResponse({ job });
    });
    return true;
  }

  if (msg?.type === "START_UNLIST_BATCH" && Array.isArray(msg.titles)) {
    if (sender?.tab?.id) {
      movingOnTabId = sender.tab.id;
    }
    unlistAllMode = Boolean(msg.unlistAll);
    unlistQueue = msg.titles.filter(Boolean);
    unlistTotal = unlistQueue.length;
    unlistIndex = 0;
    activeUnlistTitle = null;
    startedUnlistKey = null;
    sendResponse({ ok: true, count: unlistTotal });
    startNextUnlistJob();
    return true;
  }

  if (msg?.type === "GET_UNLIST_JOB") {
    const tabId = sender?.tab?.id;
    restoreUnlistStateIfNeeded().then(() => {
      const title = tabId && tabId === unlistTabId ? activeUnlistTitle : null;
      sendResponse({
        title,
        unlistAll: unlistAllMode,
        index: unlistIndex,
        total: unlistTotal,
        key: `${unlistIndex}:${title || ""}`,
      });
    });
    return true;
  }

  if (msg?.type === "SELECT_FB_DROPDOWN_OPTION" && Array.isArray(msg.targets)) {
    const tabId = sender?.tab?.id;
    if (!tabId) {
      sendResponse({ ok: false });
      return true;
    }
    chrome.scripting
      .executeScript({
        target: { tabId },
        world: "MAIN",
        args: [msg.targets],
        func: (targets) => {
          const norm = (s) =>
            (s || "")
              .replace(/[\u2013\u2014]/g, "-")
              .replace(/\s+/g, " ")
              .trim()
              .toLowerCase();
          const isVis = (el) => {
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          };

          const normTargets = targets.map(norm).filter(Boolean);

          // 1. Find visible option by exact normalized text
          let matchEl = null;
          const roleCandidates = Array.from(
            document.querySelectorAll(
              '[role="option"], [role="menuitem"], [role="menuitemradio"], [role="radio"]'
            )
          ).filter(isVis);

          for (const t of normTargets) {
            matchEl = roleCandidates.find((el) => norm(el.textContent) === t);
            if (matchEl) break;
          }

          if (!matchEl) {
            const allCandidates = Array.from(
              document.querySelectorAll("div, span, li, a, button")
            ).filter(
              (el) => isVis(el) && !el.closest('textarea, input, [contenteditable="true"]')
            );
            for (const t of normTargets) {
              const exacts = allCandidates.filter((el) => norm(el.textContent) === t);
              if (exacts.length > 0) {
                matchEl = exacts[exacts.length - 1];
                break;
              }
            }
          }

          if (!matchEl) return { ok: false, reason: "no_match" };

          const rowEl =
            matchEl.closest(
              '[role="option"], [role="menuitem"], [role="menuitemradio"], [role="radio"], [role="button"], [tabindex="0"], [tabindex="-1"]'
            ) || matchEl;

          const makeFakeEvent = (node, type) => ({
            type,
            target: node,
            currentTarget: node,
            isTrusted: true,
            button: 0,
            buttons: 1,
            preventDefault() {},
            stopPropagation() {},
            persist() {},
            nativeEvent: { isTrusted: true, target: node, button: 0 },
          });

          // 2. Directly invoke Facebook's React props / Fiber handlers in MAIN world
          let invoked = false;
          let cur = matchEl;
          for (let depth = 0; depth < 8 && cur && cur !== document.body; depth++) {
            const keys = Object.keys(cur);
            const propsKey = keys.find((k) => k.startsWith("__reactProps$"));
            if (propsKey && cur[propsKey]) {
              const p = cur[propsKey];
              if (typeof p.onPointerDown === "function") {
                try { p.onPointerDown(makeFakeEvent(cur, "pointerdown")); } catch {}
              }
              if (typeof p.onMouseDown === "function") {
                try { p.onMouseDown(makeFakeEvent(cur, "mousedown")); } catch {}
              }
              if (typeof p.onClick === "function") {
                try {
                  p.onClick(makeFakeEvent(cur, "click"));
                  invoked = true;
                  break;
                } catch {}
              }
              if (typeof p.onPress === "function") {
                try {
                  p.onPress(makeFakeEvent(cur, "press"));
                  invoked = true;
                  break;
                } catch {}
              }
            }
            cur = cur.parentElement;
          }

          // 3. Walk React Fiber tree if __reactProps$ didn't have onClick/onPress directly
          if (!invoked) {
            const fiberKey = Object.keys(rowEl).find((k) => k.startsWith("__reactFiber$")) ||
              Object.keys(matchEl).find((k) => k.startsWith("__reactFiber$"));
            let fiber = fiberKey ? (rowEl[fiberKey] || matchEl[fiberKey]) : null;
            for (let f = 0; f < 14 && fiber; f++) {
              const mp = fiber.memoizedProps;
              if (mp) {
                if (typeof mp.onPress === "function") {
                  try {
                    mp.onPress(makeFakeEvent(rowEl, "press"));
                    invoked = true;
                    break;
                  } catch {}
                }
                if (typeof mp.onClick === "function") {
                  try {
                    mp.onClick(makeFakeEvent(rowEl, "click"));
                    invoked = true;
                    break;
                  } catch {}
                }
              }
              fiber = fiber.return;
            }
          }

          // 4. Also dispatch MAIN-world pointer + mouse + native click
          const rect = rowEl.getBoundingClientRect();
          const cx = Math.round(rect.left + rect.width / 2);
          const cy = Math.round(rect.top + rect.height / 2);
          const mOpts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
          rowEl.dispatchEvent(new PointerEvent("pointerdown", { ...mOpts, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 1 }));
          rowEl.dispatchEvent(new MouseEvent("mousedown", { ...mOpts, buttons: 1 }));
          rowEl.dispatchEvent(new PointerEvent("pointerup", { ...mOpts, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 0 }));
          rowEl.dispatchEvent(new MouseEvent("mouseup", { ...mOpts, buttons: 0 }));
          rowEl.click();

          return { ok: true, matchedText: norm(matchEl.textContent), invoked };
        },
      })
      .then((results) => {
        sendResponse(results?.[0]?.result || { ok: false });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (msg?.type === "INSERT_MESSENGER_TEXT" && typeof msg.text === "string") {
    const tabId = sender?.tab?.id;
    if (!tabId) {
      sendResponse({ ok: false });
      return true;
    }
    chrome.scripting
      .executeScript({
        target: { tabId },
        world: "MAIN",
        args: [msg.text],
        func: (replyText) => {
          const isVis = (el) => {
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          };
          const boxes = Array.from(
            document.querySelectorAll(
              'div[role="textbox"][contenteditable="true"], div[data-lexical-editor="true"][contenteditable="true"]'
            )
          ).filter((el) => {
            if (!isVis(el)) return false;
            const aria = (el.getAttribute("aria-label") || "").toLowerCase();
            return !aria.includes("search");
          });
          const composer = boxes[boxes.length - 1];
          if (!composer) return { ok: false, reason: "no-composer" };

          composer.focus();
          composer.click();
          const sel = window.getSelection();
          if (sel) {
            const range = document.createRange();
            range.selectNodeContents(composer);
            sel.removeAllRanges();
            sel.addRange(range);
          }

          if ((composer.textContent || "").trim().length > 0) {
            try {
              document.execCommand("selectAll", false, null);
              document.execCommand("delete", false, null);
            } catch {}
          }

          // Method 1: MAIN-world execCommand
          try {
            document.execCommand("insertText", false, replyText);
          } catch {}

          // Method 2: Lexical beforeinput event (works even in unfocused/background tabs)
          if (!(composer.textContent || "").trim()) {
            try {
              composer.dispatchEvent(
                new InputEvent("beforeinput", {
                  inputType: "insertText",
                  data: replyText,
                  bubbles: true,
                  cancelable: true,
                  composed: true,
                })
              );
            } catch {}
          }

          // Method 3: ClipboardEvent paste fallback (only if still empty)
          if (!(composer.textContent || "").trim()) {
            try {
              const dt = new DataTransfer();
              dt.setData("text/plain", replyText);
              composer.dispatchEvent(
                new ClipboardEvent("paste", {
                  clipboardData: dt,
                  bubbles: true,
                  cancelable: true,
                })
              );
            } catch {}
          }

          const landed = (composer.textContent || "").replace(/\s+/g, " ").trim();
          return { ok: landed.length > 0, landed };
        },
      })
      .then((results) => sendResponse(results?.[0]?.result || { ok: false }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg?.type === "CLICK_MESSENGER_SEND") {
    const tabId = sender?.tab?.id;
    if (!tabId) {
      sendResponse({ ok: false });
      return true;
    }
    chrome.scripting
      .executeScript({
        target: { tabId },
        world: "MAIN",
        func: () => {
          const isVis = (el) => {
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          };
          const boxes = Array.from(
            document.querySelectorAll(
              'div[role="textbox"][contenteditable="true"], div[data-lexical-editor="true"][contenteditable="true"]'
            )
          ).filter((el) => {
            if (!isVis(el)) return false;
            const aria = (el.getAttribute("aria-label") || "").toLowerCase();
            return !aria.includes("search");
          });
          const composer = boxes[boxes.length - 1];
          if (!composer) return { ok: false, reason: "no-composer" };

          const cRect = composer.getBoundingClientRect();
          const rowBtns = Array.from(
            document.querySelectorAll('div[role="button"], button, span[role="button"]')
          ).filter((el) => {
            if (!isVis(el)) return false;
            const r = el.getBoundingClientRect();
            return (
              r.top >= cRect.top - 40 &&
              r.bottom <= cRect.bottom + 40 &&
              r.left >= cRect.right - 35
            );
          });

          const sendBtn =
            rowBtns.find((el) => {
              const lbl = (el.getAttribute("aria-label") || "").toLowerCase();
              return (
                (lbl.includes("press enter to send") || lbl.includes("send")) &&
                !lbl.includes("like") &&
                !lbl.includes("voice") &&
                !lbl.includes("sticker") &&
                !lbl.includes("audio")
              );
            }) || rowBtns[rowBtns.length - 1];

          if (sendBtn) {
            // Invoke React onClick/onPress in MAIN world if present
            let cur = sendBtn;
            for (let i = 0; i < 4 && cur; i++) {
              const pk = Object.keys(cur).find((k) => k.startsWith("__reactProps$"));
              if (pk && cur[pk]) {
                if (typeof cur[pk].onClick === "function") {
                  try { cur[pk].onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: cur, target: cur }); } catch {}
                }
                if (typeof cur[pk].onPress === "function") {
                  try { cur[pk].onPress({ preventDefault() {}, stopPropagation() {}, currentTarget: cur, target: cur }); } catch {}
                }
              }
              cur = cur.parentElement;
            }
            const r = sendBtn.getBoundingClientRect();
            const mOpts = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
            sendBtn.dispatchEvent(new PointerEvent("pointerdown", { ...mOpts, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 1 }));
            sendBtn.dispatchEvent(new MouseEvent("mousedown", { ...mOpts, buttons: 1 }));
            sendBtn.dispatchEvent(new PointerEvent("pointerup", { ...mOpts, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 0 }));
            sendBtn.dispatchEvent(new MouseEvent("mouseup", { ...mOpts, buttons: 0 }));
            sendBtn.click();
            return { ok: true, method: "button" };
          }

          composer.focus();
          const enterOpts = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
          composer.dispatchEvent(new KeyboardEvent("keydown", enterOpts));
          composer.dispatchEvent(new KeyboardEvent("keyup", enterOpts));
          return { ok: true, method: "enter" };
        },
      })
      .then((results) => sendResponse(results?.[0]?.result || { ok: false }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg?.type === "SYNC_AUTH_TOKEN" && typeof msg.token === "string" && msg.token.trim()) {
    chrome.storage.local.set({ movingon_auth_token: msg.token.trim() });
    sendResponse({ ok: true });
    return true;
  }

  if (msg?.type === "SYNC_AI_SELLER_CONTEXT" && Array.isArray(msg.listings)) {
    chrome.storage.local.get("movingon_ai_seller_context", (res) => {
      const prev = res?.movingon_ai_seller_context || {};
      const mergedListings = msg.listings.length > 0 ? msg.listings : (prev.listings || []);
      chrome.storage.local.set({
        movingon_ai_seller_context: {
          listings: mergedListings,
          selectedDates:
            Array.isArray(msg.selectedDates) && msg.selectedDates.length > 0
              ? msg.selectedDates
              : prev.selectedDates || [],
          dateTimes:
            msg.dateTimes && Object.keys(msg.dateTimes).length > 0
              ? msg.dateTimes
              : prev.dateTimes || {},
          propertyAddress: msg.propertyAddress || prev.propertyAddress || "",
          updatedAt: Date.now(),
        },
      });
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg?.type === "PULL_AI_SELLER_CONTEXT") {
    (async () => {
      const tabs = await chrome.tabs.query({
        url: [
          "https://www.movingonpantry.com/*",
          "https://movingonpantry.com/*",
          "https://movingon-nine.vercel.app/*",
          "http://localhost:3000/*",
          "http://localhost:3001/*",
        ],
      });
      let extracted = null;
      for (const tab of tabs || []) {
        if (!tab.id) continue;
        try {
          const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
              const seen = new Set();
              const out = [];
              const add = (title, price, condition, description) => {
                const t = String(title || "").trim();
                if (!t) return;
                const k = t.toLowerCase();
                if (seen.has(k)) return;
                seen.add(k);
                out.push({
                  title: t,
                  price: Number(price || 0),
                  condition: condition || "good",
                  description: description || "",
                });
              };
              try {
                const pub = JSON.parse(window.localStorage.getItem("movingon_published_listings") || "[]");
                if (Array.isArray(pub)) {
                  for (const l of pub) add(l?.title || l?.name, l?.price || l?.estimated_value, l?.condition, l?.description);
                }
              } catch {}
              try {
                const pol = JSON.parse(window.localStorage.getItem("movingon_polished_listings") || "{}");
                if (pol && typeof pol === "object" && !Array.isArray(pol)) {
                  for (const l of Object.values(pol)) add(l?.title || l?.name, l?.price || l?.estimated_value, l?.condition, l?.description);
                }
              } catch {}
              if (out.length === 0) {
                try {
                  const saved = JSON.parse(window.localStorage.getItem("movingon_saved_items") || "[]");
                  if (Array.isArray(saved)) {
                    for (const it of saved) {
                      if (it?.disposition && it.disposition !== "sell") continue;
                      add(it?.name || it?.title, it?.estimated_value || it?.price, it?.condition, it?.description);
                    }
                  }
                } catch {}
              }
              let selectedDates = [];
              let dateTimes = {};
              let activeProp = null;
              try { selectedDates = JSON.parse(window.localStorage.getItem("movingon_selected_dates") || "[]"); } catch {}
              try { dateTimes = JSON.parse(window.localStorage.getItem("movingon_date_times") || "{}"); } catch {}
              try { activeProp = JSON.parse(window.localStorage.getItem("movingon_active_property") || "null"); } catch {}
              const token = (window.localStorage.getItem("movingon_auth_token") || "").trim();
              return {
                token,
                listings: out,
                selectedDates: Array.isArray(selectedDates) ? selectedDates : [],
                dateTimes: dateTimes && typeof dateTimes === "object" ? dateTimes : {},
                propertyAddress: typeof activeProp?.address === "string" ? activeProp.address.trim() : "",
                propertyId: activeProp?.id || null,
              };
            },
          });
          const r = results?.[0]?.result;
          if (r && (r.listings?.length > 0 || r.token || r.propertyAddress)) {
            extracted = r;
            if (r.listings?.length > 0) break;
          }
        } catch {
          // ignore tab read error
        }
      }

      if (extracted?.token && extracted.token !== "demo-token") {
        await chrome.storage.local.set({ movingon_auth_token: extracted.token });
      }

      // If tab localStorage had no listings yet, fetch them directly from MovingOn API using the auth token
      const stored = await chrome.storage.local.get(["movingon_auth_token", "movingon_ai_seller_context"]);
      const token = (extracted?.token && extracted.token !== "demo-token")
        ? extracted.token
        : (stored?.movingon_auth_token || "");
      let listings = extracted?.listings || [];
      let selectedDates =
        Array.isArray(extracted?.selectedDates) && extracted.selectedDates.length > 0
          ? extracted.selectedDates
          : stored?.movingon_ai_seller_context?.selectedDates || [];
      let dateTimes =
        extracted?.dateTimes && Object.keys(extracted.dateTimes).length > 0
          ? extracted.dateTimes
          : stored?.movingon_ai_seller_context?.dateTimes || {};
      let propertyAddress = extracted?.propertyAddress || stored?.movingon_ai_seller_context?.propertyAddress || "";
      let propertyId = extracted?.propertyId || stored?.movingon_ai_seller_context?.propertyId || null;

      const needsRemoteListings = listings.length === 0;
      const needsRemoteDates =
        selectedDates.length === 0 ||
        !selectedDates.some((d) => Boolean((dateTimes[d] || "").trim()));

      if ((needsRemoteListings || needsRemoteDates) && token && token !== "demo-token") {
        try {
          if (!propertyId) {
            const pRes = await fetch("https://movingon-api.onrender.com/properties", {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (pRes.ok) {
              const props = await pRes.json().catch(() => []);
              if (Array.isArray(props) && props.length > 0) {
                propertyId = props[0].id;
                if (!propertyAddress && props[0].address) propertyAddress = props[0].address;
              }
            }
          }
          if (propertyId && needsRemoteListings) {
            const lRes = await fetch(`https://movingon-api.onrender.com/properties/${propertyId}/listings`, {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (lRes.ok) {
              const remoteListings = await lRes.json().catch(() => []);
              if (Array.isArray(remoteListings)) {
                listings = remoteListings
                  .filter((l) => l && l.status !== "unlisted" && l.status !== "deleted" && l.title)
                  .map((l) => ({
                    title: l.title,
                    price: Number(l.price || 0),
                    condition: "good",
                    description: l.description || "",
                  }));
              }
            }
          }
          if (propertyId && needsRemoteDates) {
            const psRes = await fetch(`https://movingon-api.onrender.com/properties/${propertyId}/portal-state`, {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (psRes.ok) {
              const psData = await psRes.json().catch(() => null);
              const st = psData?.state;
              if (st && typeof st === "object") {
                if (Array.isArray(st.selectedDates) && st.selectedDates.length > 0) {
                  selectedDates = st.selectedDates;
                }
                if (st.dateTimes && typeof st.dateTimes === "object" && Object.keys(st.dateTimes).length > 0) {
                  dateTimes = st.dateTimes;
                }
              }
            }
          }
        } catch {
          // ignore network errors
        }
      }

      const prev = stored?.movingon_ai_seller_context || {};
      const nextCtx = {
        listings: listings.length > 0 ? listings : (prev.listings || []),
        selectedDates: selectedDates.length > 0 ? selectedDates : (prev.selectedDates || []),
        dateTimes: Object.keys(dateTimes).length > 0 ? dateTimes : (prev.dateTimes || {}),
        propertyAddress: propertyAddress || prev.propertyAddress || "",
        propertyId: propertyId || prev.propertyId || null,
        updatedAt: Date.now(),
      };
      await chrome.storage.local.set({ movingon_ai_seller_context: nextCtx });
      sendResponse({ ok: true, count: nextCtx.listings.length });
    })().catch((err) => {
      sendResponse({ ok: false, error: err?.message || String(err) });
    });
    return true;
  }

  if (msg?.type === "GENERATE_AI_SELLER_REPLY") {
    const payload = msg.payload || {};

    const readTokenFromMovingOnTab = () =>
      new Promise((resolve) => {
        chrome.tabs.query(
          {
            url: [
              "https://www.movingonpantry.com/*",
              "https://movingonpantry.com/*",
              "https://movingon-nine.vercel.app/*",
              "http://localhost:3000/*",
              "http://localhost:3001/*",
            ],
          },
          async (tabs) => {
            for (const tab of tabs || []) {
              if (!tab.id) continue;
              try {
                const results = await chrome.scripting.executeScript({
                  target: { tabId: tab.id },
                  func: () => window.localStorage.getItem("movingon_auth_token") || "",
                });
                const t = (results?.[0]?.result || "").trim();
                if (t && t !== "demo-token") {
                  chrome.storage.local.set({ movingon_auth_token: t });
                  resolve(t);
                  return;
                }
              } catch {
                // ignore tab read errors
              }
            }
            resolve("");
          }
        );
      });

    const getAuthToken = async (forceRefresh = false) => {
      if (!forceRefresh) {
        const stored = await chrome.storage.local.get("movingon_auth_token");
        const t = (stored?.movingon_auth_token || "").trim();
        if (t && t !== "demo-token") return t;
      }
      return await readTokenFromMovingOnTab();
    };

    const callReplyApi = async (token) => {
      const headers = { "Content-Type": "application/json" };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch("https://www.movingonpantry.com/api/marketplace-reply", {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      return { res, data };
    };

    (async () => {
      let token = await getAuthToken(false);

      // Hydrate pickup dates/times from backend portal-state if missing from payload
      const hasDates = Array.isArray(payload.selectedDates) && payload.selectedDates.length > 0;
      const hasTimes =
        hasDates &&
        payload.dateTimes &&
        payload.selectedDates.some((d) => Boolean((payload.dateTimes[d] || "").trim()));
      if ((!hasDates || !hasTimes) && token && token !== "demo-token") {
        try {
          const stored = await chrome.storage.local.get("movingon_ai_seller_context");
          const prev = stored?.movingon_ai_seller_context || {};
          let propId = prev.propertyId || null;
          let propAddr = payload.propertyAddress || prev.propertyAddress || "";
          if (!propId) {
            const pRes = await fetch("https://movingon-api.onrender.com/properties", {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (pRes.ok) {
              const props = await pRes.json().catch(() => []);
              if (Array.isArray(props) && props.length > 0) {
                propId = props[0].id;
                if (!propAddr && props[0].address) propAddr = props[0].address;
              }
            }
          }
          if (propId) {
            const psRes = await fetch(
              `https://movingon-api.onrender.com/properties/${propId}/portal-state`,
              { headers: { Authorization: `Bearer ${token}` } }
            );
            if (psRes.ok) {
              const psData = await psRes.json().catch(() => null);
              const st = psData?.state;
              if (st && typeof st === "object") {
                if (Array.isArray(st.selectedDates) && st.selectedDates.length > 0) {
                  payload.selectedDates = st.selectedDates;
                }
                if (
                  st.dateTimes &&
                  typeof st.dateTimes === "object" &&
                  Object.keys(st.dateTimes).length > 0
                ) {
                  payload.dateTimes = st.dateTimes;
                }
                if (propAddr && !payload.propertyAddress) {
                  payload.propertyAddress = propAddr;
                }
                await chrome.storage.local.set({
                  movingon_ai_seller_context: {
                    ...prev,
                    selectedDates: payload.selectedDates || prev.selectedDates || [],
                    dateTimes: payload.dateTimes || prev.dateTimes || {},
                    propertyAddress: payload.propertyAddress || prev.propertyAddress || "",
                    propertyId: propId,
                    updatedAt: Date.now(),
                  },
                });
              }
            }
          }
        } catch {
          // ignore network errors and proceed with existing payload
        }
      }

      let { res, data } = await callReplyApi(token);
      if (res.status === 401) {
        const refreshed = await getAuthToken(true);
        if (refreshed && refreshed !== token) {
          token = refreshed;
          ({ res, data } = await callReplyApi(token));
        }
      }
      if (!res.ok) {
        if (res.status === 401) {
          throw new Error("Auth required — open MovingOn tab & sign in");
        }
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      return data;
    })()
      .then((data) => {
        chrome.storage.local.get("movingon_ai_seller_stats", (s) => {
          const prev = s?.movingon_ai_seller_stats || {};
          chrome.storage.local.set({
            movingon_ai_seller_stats: {
              repliesSent: (prev.repliesSent || 0) + (data?.reply ? 1 : 0),
              lastReplyAt: Date.now(),
              lastError: null,
            },
          });
        });
        if (data?.pickupConfirmed && movingOnTabId !== null) {
          chrome.tabs
            .sendMessage(movingOnTabId, {
              type: "BUYER_MESSAGE_SYNC",
              itemName: payload.itemName || "Marketplace Item",
              buyerMessage: payload.buyerMessage || "",
              confirmedDate: data.confirmedDate || null,
            })
            .catch(() => {});
        }
        sendResponse({ ok: true, data });
      })
      .catch((err) => {
        chrome.storage.local.get("movingon_ai_seller_stats", (s) => {
          const prev = s?.movingon_ai_seller_stats || {};
          chrome.storage.local.set({
            movingon_ai_seller_stats: {
              repliesSent: prev.repliesSent || 0,
              lastReplyAt: prev.lastReplyAt || null,
              lastError: String(err),
            },
          });
        });
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (msg?.type === "CLICK_FB_DELETE_CONFIRM") {
    const tabId = sender?.tab?.id;
    const targets = Array.isArray(msg.targets) && msg.targets.length > 0 ? msg.targets : ["delete"];
    if (!tabId) {
      sendResponse({ ok: false });
      return true;
    }
    chrome.scripting
      .executeScript({
        target: { tabId },
        world: "MAIN",
        args: [targets],
        func: (keywords) => {
          const norm = (s) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();
          const isVis = (el) => {
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          };
          const normKeys = keywords.map(norm).filter(Boolean);

          const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(isVis);
          const dlg =
            dialogs.find((d) => {
              const t = norm(d.textContent);
              return (
                t.includes("are you sure") ||
                t.includes("prefer not to answer") ||
                t.includes("rather not answer") ||
                t.includes("why are you") ||
                t.includes("did you sell") ||
                (t.includes("cancel") && t.includes("delete"))
              );
            }) || dialogs[dialogs.length - 1];

          const searchRoot = dlg || document;
          const candidates = Array.from(
            searchRoot.querySelectorAll(
              'div[role="button"], button, div[role="radio"], label, div[role="menuitem"], span'
            )
          ).filter(isVis);

          let matchBtn = null;
          for (const kw of normKeys) {
            // Pass 1: exact match
            matchBtn = candidates.find((el) => {
              const txt = norm(el.textContent);
              const aria = norm(el.getAttribute("aria-label"));
              return txt === kw || aria === kw;
            });
            if (matchBtn) break;
            // Pass 2: contains match for longer phrases like "prefer not to answer"
            if (kw.length > 8) {
              matchBtn = candidates.find((el) => norm(el.textContent).includes(kw));
              if (matchBtn) break;
            }
          }

          if (!matchBtn) return { ok: false, reason: "no_match" };

          const delBtn =
            matchBtn.closest('div[role="button"], button, div[role="radio"], label') || matchBtn;

          const makeEv = (node, type) => ({
            type,
            target: node,
            currentTarget: node,
            isTrusted: true,
            button: 0,
            buttons: 1,
            preventDefault() {},
            stopPropagation() {},
            persist() {},
            nativeEvent: { isTrusted: true, target: node, button: 0 },
          });

          // 1. Direct React props / Fiber invocation
          let invoked = false;
          let cur = delBtn;
          for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
            const propsKey = Object.keys(cur).find((k) => k.startsWith("__reactProps$"));
            if (propsKey && cur[propsKey]) {
              const p = cur[propsKey];
              if (typeof p.onClick === "function") {
                try { p.onClick(makeEv(cur, "click")); invoked = true; break; } catch {}
              }
              if (typeof p.onPress === "function") {
                try { p.onPress(makeEv(cur, "press")); invoked = true; break; } catch {}
              }
            }
            cur = cur.parentElement;
          }
          if (!invoked) {
            const fiberKey = Object.keys(delBtn).find((k) => k.startsWith("__reactFiber$"));
            let fiber = fiberKey ? delBtn[fiberKey] : null;
            for (let f = 0; f < 12 && fiber; f++) {
              const mp = fiber.memoizedProps;
              if (mp?.onPress) {
                try { mp.onPress(makeEv(delBtn, "press")); invoked = true; break; } catch {}
              }
              if (mp?.onClick) {
                try { mp.onClick(makeEv(delBtn, "click")); invoked = true; break; } catch {}
              }
              fiber = fiber.return;
            }
          }

          // 2. MAIN-world pointer + mouse + native click
          const rect = delBtn.getBoundingClientRect();
          const cx = Math.round(rect.left + rect.width / 2);
          const cy = Math.round(rect.top + rect.height / 2);
          const mOpts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
          delBtn.dispatchEvent(new PointerEvent("pointerdown", { ...mOpts, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 1 }));
          delBtn.dispatchEvent(new MouseEvent("mousedown", { ...mOpts, buttons: 1 }));
          delBtn.dispatchEvent(new PointerEvent("pointerup", { ...mOpts, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 0 }));
          delBtn.dispatchEvent(new MouseEvent("mouseup", { ...mOpts, buttons: 0 }));
          delBtn.click();

          return { ok: true, invoked, matched: norm(delBtn.textContent) };
        },
      })
      .then((res) => sendResponse(res?.[0]?.result || { ok: false }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg?.type === "UNLIST_ITEM_DONE") {
    const tabId = sender?.tab?.id;
    restoreUnlistStateIfNeeded().then(() => {
      if (tabId && tabId === unlistTabId) {
        if (unlistAllMode && msg.deleted === false) {
          // No more listings left on the account -> stop and return to MovingOn!
          unlistAllMode = false;
          unlistQueue = [];
          activeUnlistTitle = null;
          startedUnlistKey = null;
          clearWatchdog();
          chrome.storage.local.remove("movingon_unlist_state");
          returnToMovingOnTab();
        } else {
          setTimeout(() => startNextUnlistJob(), 500);
        }
      }
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg?.type === "UNLIST_COMPLETE") {
    unlistQueue = [];
    activeUnlistTitle = null;
    returnToMovingOnTab();
    sendResponse({ ok: true });
    return true;
  }

  if (msg?.type === "JOB_STARTED") {
    restorePostStateIfNeeded().then(() => {
      if (msg.jobId && msg.jobId === activeJob?.jobId) {
        startedJobId = msg.jobId;
      }
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg?.type === "JOB_PUBLISHED") {
    const tabId = sender?.tab?.id;
    const doneJobId = msg.jobId;
    restorePostStateIfNeeded().then(() => {
      if (tabId && tabId === activeTabId && doneJobId && doneJobId === activeJob?.jobId) {
        setTimeout(() => startNextJob(doneJobId), 600);
      }
      sendResponse({ ok: true });
    });
    return true;
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete") {
    restoreUnlistStateIfNeeded().then(() => {
      if (tabId === unlistTabId && activeUnlistTitle) {
        const key = `${unlistIndex}:${activeUnlistTitle}`;
        if (startedUnlistKey === key) return;
        startedUnlistKey = key;
        chrome.scripting
          .executeScript({ target: { tabId }, files: ["unlist.js"] })
          .catch((err) => console.warn("MovingOn Unlist inject error:", err));
      }
    });
  }
  restorePostStateIfNeeded().then(() => {
    if (tabId !== activeTabId || !activeJob) return;

    if (changeInfo.status === "complete") {
      tryInjectAutofill(tabId, tab?.url);
    } else if (changeInfo.url && changeInfo.url.includes("/marketplace/create")) {
      // Handle Facebook SPA route transitions that don't fire status="complete"
      setTimeout(() => {
        chrome.tabs.get(tabId, (t) => {
          if (chrome.runtime.lastError || !t) return;
          tryInjectAutofill(t.id, t.url);
        });
      }, 900);
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === activeTabId) {
    activeTabId = null;
    activeJob = null;
    startedJobId = null;
    if (jobQueue.length > 0) {
      startNextJob();
    }
  }
});
