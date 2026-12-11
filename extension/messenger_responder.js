(function runMovingOnAiSeller() {
  if (window.__movingonAiSellerActive) return;
  window.__movingonAiSellerActive = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const repliedKeys = new Set();
  const sentReplyTexts = new Set();
  const failedAttempts = new Map();
  const lastReplySentByThread = new Map();
  let pendingReply = null; // { threadPath, threadKey, buyerText, fireAt, timerId }
  let isReplying = false;
  let lastUnreadClickAt = 0;

  function log(...args) {
    console.log("[MovingOn AI Seller]", ...args);
  }

  function normText(s) {
    return (s || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function isInboxPage() {
    const host = window.location.hostname;
    const path = window.location.pathname;
    if (host.includes("messenger.com")) return true;
    if (path.startsWith("/messages") || path.startsWith("/marketplace/inbox")) {
      return true;
    }
    // Also activate if a Facebook Messenger chat box is open on any facebook.com page
    return Boolean(
      document.querySelector(
        'div[role="textbox"][contenteditable="true"][aria-label*="Message" i]'
      )
    );
  }

  function removePill() {
    const pill = document.getElementById("movingon-aiseller-pill");
    if (pill) pill.remove();
  }

  function showPill(text, isDone = false) {
    if (!isInboxPage()) {
      removePill();
      return;
    }
    let pill = document.getElementById("movingon-aiseller-pill");
    if (!pill) {
      pill = document.createElement("div");
      pill.id = "movingon-aiseller-pill";
      Object.assign(pill.style, {
        position: "fixed",
        bottom: "20px",
        left: "20px",
        zIndex: "2147483647",
        padding: "8px 14px",
        borderRadius: "999px",
        fontFamily: '-apple-system, BlinkMacSystemFont, "Inter", sans-serif',
        fontSize: "12px",
        fontWeight: "600",
        boxShadow: "0 6px 22px rgba(0,0,0,0.18)",
        border: "1px solid rgba(0,0,0,0.1)",
        pointerEvents: "none",
      });
      document.body.appendChild(pill);
    }
    pill.style.background = isDone ? "#111111" : "rgba(255,255,255,0.96)";
    pill.style.color = isDone ? "#ffffff" : "#111111";
    pill.textContent = text;
  }

  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function findComposer() {
    const boxes = Array.from(
      document.querySelectorAll(
        'div[role="textbox"][contenteditable="true"], div[data-lexical-editor="true"][contenteditable="true"]'
      )
    ).filter((el) => {
      if (!isVisible(el)) return false;
      const aria = (el.getAttribute("aria-label") || "").toLowerCase();
      if (aria.includes("search")) return false;
      return true;
    });
    return boxes[boxes.length - 1] || null;
  }

  function isNoiseText(txt) {
    if (!txt || txt.length < 2 || txt.length > 600) return true;
    if (
      /^(sent|delivered|seen|active|active now|today|yesterday|enter|you sent|replied to|reacted|marketplace|aa|message|esc|\d{1,2}:\d{2}\s*(am|pm)?)$/i.test(
        txt
      )
    ) {
      return true;
    }
    if (/^(mon|tue|wed|thu|fri|sat|sun)\s+\d{1,2}:\d{2}/i.test(txt)) {
      return true;
    }
    if (
      /^(view listing|view buyer|mark as sold|mark as pending|rate buyer|more options|buyer is asking about|you listed this|end-to-end encrypted|messages and calls are secured|create a plan|suggested replies|beware of common scams|watch out for fake emails|to help identify and reduce scams|learn more|message sent)/i.test(
        txt
      ) ||
      /·\s*buyer$/i.test(txt)
    ) {
      return true;
    }
    return false;
  }

  // Detect if an element sits inside a colored outgoing (seller) bubble (blue/purple/accent)
  function hasSellerBubbleColor(el) {
    let cur = el;
    for (let i = 0; i < 6 && cur && cur !== document.body; i++) {
      const bg = window.getComputedStyle(cur).backgroundColor || "";
      const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (m) {
        const r = parseInt(m[1], 10);
        const g = parseInt(m[2], 10);
        const b = parseInt(m[3], 10);
        const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
        if (a > 0.2) {
          // Outgoing Messenger bubbles are saturated blue/purple/colored (not white or neutral gray)
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          if (maxC - minC > 35) {
            return true;
          }
        }
      }
      cur = cur.parentElement;
    }
    return false;
  }

  // Walk up the DOM from the composer to find the exact chat container
  // (works identically for Facebook mini chat popups, Marketplace Inbox, and full-page Messenger)
  function findChatContainer(composer) {
    if (!composer) {
      return document.querySelector('div[role="main"]') || document.body;
    }
    const cRect = composer.getBoundingClientRect();
    let cur = composer.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const r = cur.getBoundingClientRect();
      if (r.height >= 260 && r.width >= 260) {
        const hasMsgAbove = Array.from(cur.querySelectorAll('div[dir="auto"]')).some(
          (el) => {
            if (!isVisible(el)) return false;
            if (el.closest('[role="textbox"]')) return false;
            const er = el.getBoundingClientRect();
            return er.bottom < cRect.top - 4 && er.top >= r.top + 30;
          }
        );
        if (hasMsgAbove) {
          return cur;
        }
      }
      cur = cur.parentElement;
    }
    return (
      composer.closest('div[role="dialog"]') ||
      composer.closest('div[role="main"]') ||
      document.querySelector('div[role="main"]') ||
      document.body
    );
  }

  function extractConversation(composer, savedSentTexts) {
    const main = findChatContainer(composer);

    const composerTop = composer
      ? composer.getBoundingClientRect().top
      : window.innerHeight;

    const mainRect = main.getBoundingClientRect();
    if (mainRect.width < 100) return { messages: [], latestIncoming: null, containerText: "" };

    const rawNodes = Array.from(main.querySelectorAll('div[dir="auto"]'));
    const seenTexts = new Set();
    const messages = [];

    for (const el of rawNodes) {
      if (!isVisible(el)) continue;
      if (el.closest('[role="textbox"]')) continue;
      if (el.closest('[role="button"]')) continue;
      if (el.closest('[role="navigation"]')) continue;
      if (el.closest('[role="complementary"]')) continue;
      if (el.closest('a[role="link"]')) continue;
      if (el.parentElement && el.parentElement.closest('div[dir="auto"]')) continue;

      const r = el.getBoundingClientRect();
      if (r.bottom > composerTop - 4) continue;
      if (r.top < mainRect.top + 50) continue;
      if (r.width > mainRect.width * 0.85) continue;

      const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (isNoiseText(txt)) continue;

      const nTxt = normText(txt);
      const isKnownSellerText =
        sentReplyTexts.has(nTxt) ||
        (Array.isArray(savedSentTexts) && savedSentTexts.includes(nTxt));

      const distFromLeft = r.left - mainRect.left;
      const distFromRight = mainRect.right - r.right;
      const isColoredOutgoing = hasSellerBubbleColor(el);

      let role;
      if (isKnownSellerText || isColoredOutgoing) {
        role = "seller";
      } else if (distFromRight < distFromLeft) {
        role = "seller";
      } else {
        if (distFromLeft > mainRect.width * 0.32) {
          continue;
        }
        role = "buyer";
      }

      const sig = `${Math.round(r.top)}::${role}::${txt}`;
      if (seenTexts.has(sig)) continue;
      seenTexts.add(sig);

      messages.push({ role, text: txt, top: r.top });
    }

    messages.sort((a, b) => a.top - b.top);
    const containerText = (main.textContent || "").toLowerCase();
    if (messages.length === 0) return { messages: [], latestIncoming: null, containerText };

    const lastMsg = messages[messages.length - 1];
    if (lastMsg.role !== "buyer") {
      return { messages, latestIncoming: null, containerText };
    }

    const headerSig = containerText.slice(0, 80).replace(/\s+/g, " ").trim();
    const threadKey = `${window.location.pathname}::${headerSig}::${lastMsg.text}`;
    return {
      messages,
      latestIncoming: { text: lastMsg.text, threadKey },
      containerText,
    };
  }

  function clickNextUnreadThread() {
    const now = Date.now();
    if (now - lastUnreadClickAt < 8000) return false;

    const nav =
      document.querySelector('div[role="navigation"]') ||
      document.querySelector('div[aria-label*="Chats" i]') ||
      document.querySelector('div[aria-label*="Marketplace" i]') ||
      document.body;

    const candidates = Array.from(
      nav.querySelectorAll(
        'a[href*="/messages/t/"], a[href*="/marketplace/inbox"], div[role="row"], div[role="listitem"]'
      )
    ).filter(isVisible);

    for (const item of candidates) {
      const link =
        item.tagName === "A"
          ? item
          : item.querySelector('a[role="link"], div[role="button"]') || item;
      const aria = (
        item.getAttribute("aria-label") ||
        link.getAttribute("aria-label") ||
        ""
      ).toLowerCase();
      const hasUnreadAria =
        aria.includes("unread") ||
        Boolean(
          item.querySelector(
            '[aria-label*="unread" i], [aria-label*="Mark as read" i]'
          )
        );

      let hasBoldText = false;
      const spans = item.querySelectorAll("span");
      for (const s of spans) {
        const weight = parseInt(
          window.getComputedStyle(s).fontWeight || "400",
          10
        );
        const t = (s.textContent || "").trim();
        if (weight >= 600 && t.length > 2 && !t.includes("Marketplace")) {
          hasBoldText = true;
          break;
        }
      }

      if (hasUnreadAria || hasBoldText) {
        const href = link.getAttribute("href") || "";
        if (
          href &&
          window.location.pathname &&
          href.includes(window.location.pathname)
        ) {
          continue;
        }
        lastUnreadClickAt = now;
        log("Opening unread thread:", href || aria || "row");
        showPill("MovingOn AI Seller: Opening unread message...");
        link.click();
        return true;
      }
    }
    return false;
  }

  async function sendReplyInMessenger(replyText) {
    const composer = findComposer();
    if (!composer) {
      log("Composer not found");
      return false;
    }

    composer.focus();
    composer.click();
    await sleep(150);

    // Clear any existing draft text cleanly
    if ((composer.textContent || "").trim().length > 0) {
      document.execCommand("selectAll", false, null);
      document.execCommand("delete", false, null);
      await sleep(120);
    }

    // Insert ONCE using execCommand("insertText") — never double-fires like bubbling paste events
    document.execCommand("insertText", false, replyText);
    await sleep(300);

    const landedText = (composer.textContent || "").replace(/\s+/g, " ").trim();
    log("Text in composer before send:", landedText);
    if (!landedText) {
      return false;
    }

    // Safety guard: never send if text was somehow duplicated
    if (landedText.length > replyText.length * 1.4) {
      log("Aborting send — detected duplicated text in composer");
      document.execCommand("selectAll", false, null);
      document.execCommand("delete", false, null);
      return false;
    }

    // Primary: use MAIN-world React/pointer click via background.js so Facebook always sends
    try {
      await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: "CLICK_MESSENGER_SEND" }, resolve);
      });
      await sleep(450);
    } catch {
      // fallback below
    }

    // Fallback: isolated-world Send button click + Enter if composer still has text
    if ((composer.textContent || "").trim().length > 0) {
      const composerRect = composer.getBoundingClientRect();
      const allButtons = Array.from(
        document.querySelectorAll('div[role="button"], button, span[role="button"]')
      ).filter((el) => {
        if (!isVisible(el)) return false;
        const r = el.getBoundingClientRect();
        return Math.abs(r.top - composerRect.top) < 60 && r.left >= composerRect.right - 25;
      });
      const sendBtn =
        allButtons.find((el) => {
          const label = (el.getAttribute("aria-label") || "").toLowerCase();
          return (
            (label.includes("press enter to send") || label.includes("send")) &&
            !label.includes("like") &&
            !label.includes("voice") &&
            !label.includes("sticker") &&
            !label.includes("audio")
          );
        }) || allButtons[allButtons.length - 1];

      if (sendBtn) {
        sendBtn.click();
        await sleep(350);
      }
      if ((composer.textContent || "").trim().length > 0) {
        composer.focus();
        const enterOpts = {
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          which: 13,
          bubbles: true,
          cancelable: true,
        };
        composer.dispatchEvent(new KeyboardEvent("keydown", enterOpts));
        composer.dispatchEvent(new KeyboardEvent("keyup", enterOpts));
        await sleep(400);
      }
    }

    const cleared = (composer.textContent || "").trim().length === 0;
    log("Message sent (composer cleared):", cleared);
    return cleared;
  }

  async function executeReplyNow(threadPath) {
    if (isReplying) return;
    if (typeof chrome === "undefined" || !chrome.runtime?.id) return;
    if (window.location.pathname !== threadPath) return;

    let storage;
    try {
      storage = await chrome.storage.local.get([
        "movingon_ai_seller_enabled",
        "movingon_ai_seller_context",
        "movingon_replied_keys",
        "movingon_sent_texts",
      ]);
    } catch {
      return;
    }

    if (storage?.movingon_ai_seller_enabled === false) {
      showPill("MovingOn AI Seller: Paused");
      return;
    }

    const savedKeys = Array.isArray(storage?.movingon_replied_keys)
      ? storage.movingon_replied_keys
      : [];
    const savedSentTexts = Array.isArray(storage?.movingon_sent_texts)
      ? storage.movingon_sent_texts
      : [];

    const composer = findComposer();
    if (!composer) return;

    const { messages, latestIncoming, containerText } = extractConversation(
      composer,
      savedSentTexts
    );
    if (!latestIncoming) {
      showPill("MovingOn AI Seller: Watching inbox");
      return;
    }

    if (
      repliedKeys.has(latestIncoming.threadKey) ||
      savedKeys.includes(latestIncoming.threadKey)
    ) {
      repliedKeys.add(latestIncoming.threadKey);
      return;
    }

    const ctx = storage?.movingon_ai_seller_context || {};
    const pageText =
      containerText ||
      (document.querySelector('div[role="main"]')?.textContent || "").toLowerCase();
    const listings = Array.isArray(ctx?.listings) ? ctx.listings : [];
    const matchedListing =
      listings.find((l) => l.title && pageText.includes(l.title.toLowerCase())) ||
      listings[0] || {
        title: "Marketplace Item",
        condition: "good",
        price: 0,
      };

    const history = messages
      .slice(0, -1)
      .slice(-10)
      .map((m) => ({ role: m.role, text: m.text }));

    isReplying = true;
    log("Generating reply for:", latestIncoming.text, "listing:", matchedListing.title);
    showPill("MovingOn AI Seller: Writing reply...");

    try {
      const resp = await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          {
            type: "GENERATE_AI_SELLER_REPLY",
            payload: {
              itemName: matchedListing.title,
              condition: matchedListing.condition || "good",
              price: matchedListing.price || 0,
              selectedDates: ctx?.selectedDates || [],
              dateTimes: ctx?.dateTimes || {},
              propertyAddress: ctx?.propertyAddress || "",
              buyerMessage: latestIncoming.text,
              history,
            },
          },
          resolve
        );
      });

      // Clean any stray parentheses and trim whitespace
      const rawReply = (resp?.data?.reply || "").replace(/[()]/g, "").replace(/\s+/g, " ").trim();
      if (resp?.ok && rawReply) {
        log("Got reply from API:", rawReply);
        const sent = await sendReplyInMessenger(rawReply);
        if (sent) {
          lastReplySentByThread.set(threadPath, Date.now());
          repliedKeys.add(latestIncoming.threadKey);
          const nReply = normText(rawReply);
          sentReplyTexts.add(nReply);
          const nextKeys = [...savedKeys.slice(-100), latestIncoming.threadKey];
          const nextSent = [...savedSentTexts.slice(-100), nReply];
          chrome.storage.local.set({
            movingon_replied_keys: nextKeys,
            movingon_sent_texts: nextSent,
          });
          showPill("MovingOn AI Seller: ✓ Replied to buyer", true);
        } else {
          failedAttempts.set(latestIncoming.threadKey, Date.now());
          showPill("MovingOn AI Seller: Could not type in box");
        }
      } else {
        log("API error:", resp?.error);
        failedAttempts.set(latestIncoming.threadKey, Date.now());
        showPill("MovingOn AI Seller: API error");
      }
    } catch (err) {
      log("Exception:", err);
      failedAttempts.set(latestIncoming.threadKey, Date.now());
      showPill("MovingOn AI Seller: Retrying...");
    } finally {
      isReplying = false;
    }
  }

  async function checkAndReply() {
    if (!isInboxPage()) {
      removePill();
      return;
    }
    if (isReplying) return;
    if (typeof chrome === "undefined" || !chrome.runtime?.id) return;

    let storage;
    try {
      storage = await chrome.storage.local.get([
        "movingon_ai_seller_enabled",
        "movingon_replied_keys",
        "movingon_sent_texts",
      ]);
    } catch {
      return;
    }

    const enabled = storage?.movingon_ai_seller_enabled !== false;
    if (!enabled) {
      if (pendingReply) {
        clearTimeout(pendingReply.timerId);
        pendingReply = null;
      }
      showPill("MovingOn AI Seller: Paused");
      return;
    }

    const savedKeys = Array.isArray(storage?.movingon_replied_keys)
      ? storage.movingon_replied_keys
      : [];
    const savedSentTexts = Array.isArray(storage?.movingon_sent_texts)
      ? storage.movingon_sent_texts
      : [];

    const composer = findComposer();
    const { messages, latestIncoming } = composer
      ? extractConversation(composer, savedSentTexts)
      : { messages: [], latestIncoming: null };

    if (!latestIncoming) {
      if (pendingReply && pendingReply.threadPath === window.location.pathname) {
        clearTimeout(pendingReply.timerId);
        pendingReply = null;
      }
      if (!clickNextUnreadThread()) {
        const lastRole =
          messages.length > 0 ? messages[messages.length - 1].role : "none";
        showPill(
          `MovingOn AI Seller: Watching (${messages.length} msgs, last: ${lastRole})`
        );
      }
      return;
    }

    if (
      repliedKeys.has(latestIncoming.threadKey) ||
      savedKeys.includes(latestIncoming.threadKey)
    ) {
      repliedKeys.add(latestIncoming.threadKey);
      if (!clickNextUnreadThread()) {
        showPill("MovingOn AI Seller: Watching inbox");
      }
      return;
    }

    const threadPath = window.location.pathname;
    const lastSentAt = lastReplySentByThread.get(threadPath) || 0;
    if (Date.now() - lastSentAt < 20000) {
      return;
    }

    const lastFail = failedAttempts.get(latestIncoming.threadKey) || 0;
    if (Date.now() - lastFail < 20000) return;

    // Schedule ~30-second natural human delay before replying
    if (
      pendingReply &&
      pendingReply.threadKey === latestIncoming.threadKey
    ) {
      const secsLeft = Math.max(
        1,
        Math.ceil((pendingReply.fireAt - Date.now()) / 1000)
      );
      showPill(`MovingOn AI Seller: Replying in ${secsLeft}s...`);
      return;
    }

    if (pendingReply) {
      clearTimeout(pendingReply.timerId);
      pendingReply = null;
    }

    const delayMs = 28000 + Math.floor(Math.random() * 5000); // 28–33 seconds
    const fireAt = Date.now() + delayMs;
    log(`New buyer message detected. Scheduling reply in ${Math.round(delayMs / 1000)}s:`, latestIncoming.text);
    showPill(`MovingOn AI Seller: Replying in ${Math.round(delayMs / 1000)}s...`);

    const timerId = setTimeout(() => {
      pendingReply = null;
      void executeReplyNow(threadPath);
    }, delayMs);

    pendingReply = {
      threadPath,
      threadKey: latestIncoming.threadKey,
      buyerText: latestIncoming.text,
      fireAt,
      timerId,
    };
  }

  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg?.type === "PING_AI_SELLER_CHECK") {
        void checkAndReply();
      }
    });
  }

  if (isInboxPage()) {
    showPill("MovingOn AI Seller: Watching inbox");
  }

  setInterval(() => {
    void checkAndReply();
  }, 2000);
})();
