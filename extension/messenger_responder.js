(function runMovingOnAiSeller() {
  if (window.__movingonAiSellerActive) return;
  window.__movingonAiSellerActive = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const repliedKeys = new Set();
  const failedAttempts = new Map();
  const lastReplySentByThread = new Map();
  let isReplying = false;
  let lastUnreadClickAt = 0;

  function log(...args) {
    console.log("[MovingOn AI Seller]", ...args);
  }

  function isInboxPage() {
    const host = window.location.hostname;
    const path = window.location.pathname;
    if (host.includes("messenger.com")) return true;
    return (
      path.startsWith("/messages") ||
      path.startsWith("/marketplace/inbox")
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
        right: "20px",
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
      /^(sent|delivered|seen|active|today|yesterday|enter|you sent|replied to|reacted|marketplace|aa|message|\d{1,2}:\d{2}\s*(am|pm)?)$/i.test(
        txt
      )
    ) {
      return true;
    }
    if (/^(mon|tue|wed|thu|fri|sat|sun)\s+\d{1,2}:\d{2}/i.test(txt)) {
      return true;
    }
    if (
      /^(view listing|view buyer|mark as sold|mark as pending|rate buyer|more options|buyer is asking about|you listed this|end-to-end encrypted|messages and calls are secured|create a plan|suggested replies|beware of common scams|watch out for fake emails|learn more|message sent)/i.test(
        txt
      )
    ) {
      return true;
    }
    return false;
  }

  function extractConversation(composer) {
    const main =
      (composer && composer.closest('div[role="main"]')) ||
      document.querySelector('div[role="main"]') ||
      document.body;

    const composerTop = composer
      ? composer.getBoundingClientRect().top
      : window.innerHeight;

    const mainRect = main.getBoundingClientRect();
    if (mainRect.width < 100) return { messages: [], latestIncoming: null };
    const midX = mainRect.left + mainRect.width * 0.5;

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
      // Must be above the composer and below the top thread header (~90px)
      if (r.bottom > composerTop - 4) continue;
      if (r.top < mainRect.top + 60) continue;
      // Ignore very wide centered system banners
      if (r.width > mainRect.width * 0.78) continue;

      const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (isNoiseText(txt)) continue;

      const distFromLeft = r.left - mainRect.left;
      const distFromRight = mainRect.right - r.right;
      const centerX = r.left + r.width / 2;
      // Ignore centered system notices / scam warning cards
      const isCenteredNotice =
        Math.abs(centerX - midX) < 40 &&
        distFromLeft > mainRect.width * 0.16 &&
        distFromRight > mainRect.width * 0.16;
      if (isCenteredNotice) continue;

      // Seller bubbles sit closer to the right edge; buyer bubbles sit closer to the left edge
      const role = distFromLeft < distFromRight ? "buyer" : "seller";

      const sig = `${Math.round(r.top)}::${role}::${txt}`;
      if (seenTexts.has(sig)) continue;
      seenTexts.add(sig);

      messages.push({ role, text: txt, top: r.top });
    }

    messages.sort((a, b) => a.top - b.top);
    if (messages.length === 0) return { messages: [], latestIncoming: null };

    const lastMsg = messages[messages.length - 1];
    if (lastMsg.role !== "buyer") {
      return { messages, latestIncoming: null };
    }

    const threadKey = `${window.location.pathname}::${messages.length}::${lastMsg.text}`;
    return {
      messages,
      latestIncoming: { text: lastMsg.text, threadKey },
    };
  }

  function clickNextUnreadThread() {
    const now = Date.now();
    if (now - lastUnreadClickAt < 6000) return false;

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

    // Clear any leftover draft text before inserting
    if ((composer.textContent || "").trim().length > 0) {
      document.execCommand("selectAll", false, null);
      document.execCommand("delete", false, null);
      await sleep(100);
    }

    // Use a single Lexical-native paste event (never double-insert)
    let inserted = false;
    try {
      const dt = new DataTransfer();
      dt.setData("text/plain", replyText);
      const pasteEvent = new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: dt,
      });
      composer.dispatchEvent(pasteEvent);
      await sleep(350);
      inserted = (composer.textContent || "").trim().length > 0;
    } catch {
      inserted = false;
    }

    // Only use execCommand fallback if paste left the composer completely empty
    if (!inserted) {
      document.execCommand("insertText", false, replyText);
      await sleep(250);
    }

    const landedText = (composer.textContent || "").trim();
    log("Text in composer before send:", landedText);
    if (!landedText) {
      return false;
    }

    const sendBtn = Array.from(
      document.querySelectorAll(
        'div[role="button"][aria-label*="Press enter to send" i], div[role="button"][aria-label*="Send" i], button[aria-label*="Send" i]'
      )
    ).find((el) => {
      if (!isVisible(el)) return false;
      const label = (el.getAttribute("aria-label") || "").toLowerCase();
      return (
        !label.includes("like") &&
        !label.includes("voice") &&
        !label.includes("sticker") &&
        !label.includes("audio")
      );
    });

    if (sendBtn) {
      log("Clicking Send button:", sendBtn.getAttribute("aria-label"));
      sendBtn.click();
    } else {
      log("Pressing Enter in composer");
      const enterOpts = {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
      };
      composer.dispatchEvent(new KeyboardEvent("keydown", enterOpts));
      composer.dispatchEvent(new KeyboardEvent("keypress", enterOpts));
      composer.dispatchEvent(new KeyboardEvent("keyup", enterOpts));
    }

    await sleep(400);
    return true;
  }

  async function checkAndReply() {
    if (!isInboxPage()) {
      removePill();
      return;
    }
    if (isReplying) return;

    const storage = await chrome.storage.local.get([
      "movingon_ai_seller_enabled",
      "movingon_ai_seller_context",
      "movingon_replied_keys",
    ]);

    const enabled = storage?.movingon_ai_seller_enabled !== false;
    if (!enabled) {
      showPill("MovingOn AI Seller: Paused");
      return;
    }

    const composer = findComposer();
    const { messages, latestIncoming } = composer
      ? extractConversation(composer)
      : { messages: [], latestIncoming: null };

    const savedKeys = Array.isArray(storage?.movingon_replied_keys)
      ? storage.movingon_replied_keys
      : [];

    if (!latestIncoming) {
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
    if (Date.now() - lastSentAt < 15000) {
      return;
    }

    const lastFail = failedAttempts.get(latestIncoming.threadKey) || 0;
    if (Date.now() - lastFail < 15000) return;

    const ctx = storage?.movingon_ai_seller_context || {};
    const pageText = (
      document.querySelector('div[role="main"]')?.textContent || ""
    ).toLowerCase();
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

      const replyText = resp?.data?.reply;
      if (resp?.ok && replyText) {
        log("Got reply from API:", replyText);
        const sent = await sendReplyInMessenger(replyText);
        if (sent) {
          lastReplySentByThread.set(threadPath, Date.now());
          repliedKeys.add(latestIncoming.threadKey);
          const nextKeys = [...savedKeys.slice(-100), latestIncoming.threadKey];
          chrome.storage.local.set({ movingon_replied_keys: nextKeys });
          showPill("MovingOn AI Seller: ✓ Replied to buyer", true);
        } else {
          failedAttempts.set(latestIncoming.threadKey, Date.now());
          showPill("MovingOn AI Seller: Could not type in box");
        }
      } else {
        log("API error:", resp?.error);
        failedAttempts.set(latestIncoming.threadKey, Date.now());
        showPill(`MovingOn AI Seller: API error`);
      }
    } catch (err) {
      log("Exception:", err);
      failedAttempts.set(latestIncoming.threadKey, Date.now());
      showPill("MovingOn AI Seller: Retrying...");
    } finally {
      isReplying = false;
    }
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

  const observer = new MutationObserver(() => {
    void checkAndReply();
  });
  observer.observe(document.body, { childList: true, subtree: true });

  setInterval(() => {
    void checkAndReply();
  }, 4000);
})();
