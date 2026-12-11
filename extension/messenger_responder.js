(function runMovingOnAiSeller() {
  if (window.__movingonAiSellerActive) return;
  window.__movingonAiSellerActive = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const repliedKeys = new Set();
  const failedAttempts = new Map();
  let isReplying = false;
  let lastUnreadClickAt = 0;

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
      document.querySelectorAll('div[role="textbox"][contenteditable="true"]')
    ).filter((el) => {
      if (!isVisible(el)) return false;
      const aria = (el.getAttribute("aria-label") || "").toLowerCase();
      // Exclude search boxes in the sidebar
      if (aria.includes("search")) return false;
      return true;
    });
    return boxes[boxes.length - 1] || null;
  }

  function isNoiseText(txt) {
    if (!txt || txt.length < 2 || txt.length > 600) return true;
    if (/^(sent|delivered|seen|active|today|yesterday|enter|you sent|replied to|reacted|marketplace|\d{1,2}:\d{2}\s*(am|pm)?)$/i.test(txt)) {
      return true;
    }
    if (/^(mon|tue|wed|thu|fri|sat|sun)\s+\d{1,2}:\d{2}/i.test(txt)) {
      return true;
    }
    if (/^(view listing|mark as sold|rate buyer|more options|buyer is asking about|you listed this)/i.test(txt)) {
      return true;
    }
    return false;
  }

  function extractConversation() {
    const main = document.querySelector('div[role="main"]') || document.body;
    const messageContainer =
      main.querySelector('div[role="grid"]') ||
      main.querySelector('div[data-scope="messages_table"]') ||
      main;
    const containerRect = messageContainer.getBoundingClientRect();
    if (containerRect.width < 100) return { messages: [], latestIncoming: null };
    const midX = containerRect.left + containerRect.width * 0.5;

    const rawNodes = Array.from(
      messageContainer.querySelectorAll(
        'div[role="row"] div[dir="auto"], div[data-scope="messages_table"] div[dir="auto"], div[role="presentation"] div[dir="auto"]'
      )
    );

    const seenTexts = new Set();
    const messages = [];

    for (const el of rawNodes) {
      if (!isVisible(el)) continue;
      if (el.closest('[role="textbox"]')) continue;
      if (el.closest('a[role="link"]')) continue;
      // Skip nested dir="auto" inside another dir="auto"
      if (el.parentElement && el.parentElement.closest('div[dir="auto"]')) continue;

      const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (isNoiseText(txt)) continue;

      const r = el.getBoundingClientRect();
      // Ignore very wide centered system banners
      if (r.width > containerRect.width * 0.8) continue;

      const centerX = r.left + r.width / 2;
      const role = centerX < midX ? "buyer" : "seller";

      // Deduplicate adjacent identical DOM nodes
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

    const links = Array.from(
      nav.querySelectorAll('a[href*="/messages/t/"], a[href*="/marketplace/inbox"], div[role="row"] a[role="link"]')
    ).filter(isVisible);

    for (const link of links) {
      const row = link.closest('div[role="row"]') || link;
      const aria = (row.getAttribute("aria-label") || link.getAttribute("aria-label") || "").toLowerCase();
      const hasUnreadAria =
        aria.includes("unread") ||
        Boolean(row.querySelector('[aria-label*="unread" i], [aria-label*="Mark as read" i]'));

      // Check for bold unread text inside the thread preview
      let hasBoldText = false;
      const spans = row.querySelectorAll("span");
      for (const s of spans) {
        const weight = parseInt(window.getComputedStyle(s).fontWeight || "400", 10);
        const t = (s.textContent || "").trim();
        if (weight >= 600 && t.length > 2 && !t.includes("Marketplace")) {
          hasBoldText = true;
          break;
        }
      }

      if (hasUnreadAria || hasBoldText) {
        // Don't re-click the currently open thread
        const href = link.getAttribute("href") || "";
        if (href && window.location.pathname && href.includes(window.location.pathname)) {
          continue;
        }
        lastUnreadClickAt = now;
        showPill("MovingOn AI Seller: Opening unread message...");
        link.click();
        return true;
      }
    }
    return false;
  }

  async function sendReplyInMessenger(replyText) {
    const composer = findComposer();
    if (!composer) return false;

    composer.focus();
    await sleep(120);

    // Clear existing draft if any, then insert text cleanly for Lexical/Draft.js
    document.execCommand("selectAll", false, null);
    document.execCommand("insertText", false, replyText);
    composer.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        data: replyText,
        inputType: "insertText",
      })
    );
    await sleep(250);

    // Verify text actually landed in the composer before sending
    const currentText = (composer.textContent || "").trim();
    if (!currentText) {
      composer.dispatchEvent(
        new InputEvent("beforeinput", {
          bubbles: true,
          cancelable: true,
          data: replyText,
          inputType: "insertText",
        })
      );
      await sleep(200);
    }

    const sendBtn = Array.from(
      document.querySelectorAll(
        'div[role="button"][aria-label*="Press enter to send" i], div[role="button"][aria-label*="Send" i], button[aria-label*="Send" i]'
      )
    ).find((el) => {
      if (!isVisible(el)) return false;
      const label = (el.getAttribute("aria-label") || "").toLowerCase();
      return !label.includes("like") && !label.includes("voice") && !label.includes("sticker");
    });

    if (sendBtn) {
      sendBtn.click();
    } else {
      composer.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          which: 13,
          bubbles: true,
          cancelable: true,
        })
      );
    }
    await sleep(300);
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
      ? extractConversation()
      : { messages: [], latestIncoming: null };

    const savedKeys = Array.isArray(storage?.movingon_replied_keys)
      ? storage.movingon_replied_keys
      : [];

    if (!latestIncoming) {
      // No unanswered buyer message in current thread -> check sidebar for unread threads
      if (!clickNextUnreadThread()) {
        showPill("MovingOn AI Seller: Watching inbox");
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

    // Backoff if a previous attempt failed for this exact message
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

    // Build prior conversation history (excluding the latest buyer message we are replying to)
    const history = messages
      .slice(0, -1)
      .slice(-10)
      .map((m) => ({ role: m.role, text: m.text }));

    isReplying = true;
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
        const sent = await sendReplyInMessenger(replyText);
        if (sent) {
          repliedKeys.add(latestIncoming.threadKey);
          const nextKeys = [...savedKeys.slice(-100), latestIncoming.threadKey];
          chrome.storage.local.set({ movingon_replied_keys: nextKeys });
          showPill("MovingOn AI Seller: ✓ Replied to buyer", true);
        } else {
          failedAttempts.set(latestIncoming.threadKey, Date.now());
          showPill("MovingOn AI Seller: Composer not ready");
        }
      } else {
        failedAttempts.set(latestIncoming.threadKey, Date.now());
        showPill("MovingOn AI Seller: Retrying...");
      }
    } catch {
      failedAttempts.set(latestIncoming.threadKey, Date.now());
      showPill("MovingOn AI Seller: Retrying...");
    } finally {
      isReplying = false;
    }
  }

  // Listen for background poll pings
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
