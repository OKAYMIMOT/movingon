(function runMovingOnAiSeller() {
  if (window.__movingonAiSellerActive) return;
  window.__movingonAiSellerActive = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const repliedKeys = new Set();
  const sentReplyTexts = new Set();
  const failedAttempts = new Map();
  const lastReplySentByThread = new Map();
  const checkedThreads = new Map(); // threadId -> timestamp last checked
  let pendingReply = null; // { threadPath, threadKey, buyerText, fireAt, timerId }
  let isReplying = false;
  let lastUnreadClickAt = 0;
  let lastScanRowCount = 0;
  let lastContextPullAt = 0;
  let lastUserActivityAt = Date.now();

  const markUserActivity = () => {
    lastUserActivityAt = Date.now();
  };
  window.addEventListener("mousemove", markUserActivity, { passive: true });
  window.addEventListener("mousedown", markUserActivity, { passive: true });
  window.addEventListener("keydown", markUserActivity, { passive: true });

  function log(...args) {
    console.log("[MovingOn AI Seller]", ...args);
  }

  function normText(s) {
    return (s || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function extractListingTitleFromChat(text) {
    const raw = (text || "").replace(/\s+/g, " ").trim();
    const dotMatch = raw.match(/[·•]\s*([^·•\n]{3,80})/);
    if (dotMatch && dotMatch[1]) {
      const candidate = dotMatch[1]
        .replace(/\b(view listing|mark as pending|mark as sold|rate buyer|more options).*$/i, "")
        .trim();
      if (candidate.length >= 3) return candidate;
    }
    return "this item";
  }

  function findMatchingListing(text, listings) {
    if (!Array.isArray(listings) || listings.length === 0) return null;
    const hay = normText(text);
    if (!hay) return null;
    // Pass 1: exact normalized title substring
    const exact = listings.find((l) => l?.title && hay.includes(normText(l.title)));
    if (exact) return exact;
    // Pass 2: significant word overlap (>= 40% or >= 2 leading words for truncated FB titles)
    for (const l of listings) {
      if (!l?.title) continue;
      const words = normText(l.title)
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3);
      if (words.length === 0) continue;
      const hits = words.filter((w) => hay.includes(w)).length;
      const leadingHits = words.slice(0, 2).filter((w) => hay.includes(w)).length;
      if (hits / words.length >= 0.4 || (words.length >= 2 && leadingHits === 2)) {
        return l;
      }
    }
    return null;
  }

  function isMarketplaceContextText(text) {
    const hay = normText(text);
    if (window.location.pathname.startsWith("/marketplace/inbox")) return true;
    return (
      hay.includes("marketplace") ||
      hay.includes("view listing") ||
      hay.includes("mark as pending") ||
      hay.includes("mark as sold") ||
      hay.includes("buyer is asking about") ||
      hay.includes("you listed this") ||
      hay.includes("is this still available") ||
      hay.includes("is this available")
    );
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
      /^(view listing|view buyer|mark as sold|mark as pending|rate buyer|more options|buyer is asking about|you listed this|end-to-end encrypted|messages and calls are secured|create a plan|suggested replies|send a quick response|tap a response to send|yes,\s*are you inter|in talks\.|sorry,\s*it'?s not av|beware of common scams|watch out for fake emails|to help identify and reduce scams|learn more|message sent)/i.test(
        txt
      ) ||
      /·\s*buyer$/i.test(txt)
    ) {
      return true;
    }
    return false;
  }

  // Detect if an element sits inside an outgoing (seller) bubble:
  // checks solid colored background, CSS gradient background (FB's purple/blue gradient),
  // white text on dark/colored bubble, or right-aligned flex container.
  function hasSellerBubbleColor(el) {
    let cur = el;
    for (let i = 0; i < 8 && cur && cur !== document.body; i++) {
      const style = window.getComputedStyle(cur);
      const bgImg = style.backgroundImage || "";
      if (bgImg && bgImg !== "none" && bgImg.includes("gradient(")) {
        return true;
      }
      const bg = style.backgroundColor || "";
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
          if (maxC - minC > 30) {
            return true;
          }
        }
      }
      if (
        style.justifyContent === "flex-end" ||
        style.alignSelf === "flex-end" ||
        style.flexDirection === "row-reverse"
      ) {
        return true;
      }
      cur = cur.parentElement;
    }
    // Check if the message row has Facebook's "You sent" accessible label/heading
    const row = el.closest('[role="row"], [role="listitem"], [data-scope="messages_table"]');
    if (row) {
      const heading = row.querySelector("h5, h4, span");
      if (heading && /^you sent$/i.test((heading.textContent || "").trim())) {
        return true;
      }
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
    const extractFromNodes = (allowScrolledAbove) => {
      const seen = new Set();
      const out = [];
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
        if (!allowScrolledAbove && r.top < mainRect.top + 50) continue;
        if (r.width > mainRect.width * 0.95) continue;

        const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (isNoiseText(txt)) continue;

        const nTxt = normText(txt);
        const isKnownSellerText =
          sentReplyTexts.has(nTxt) ||
          (Array.isArray(savedSentTexts) && savedSentTexts.includes(nTxt));

        const distFromLeft = r.left - mainRect.left;
        const distFromRight = mainRect.right - r.right;
        const isColoredOutgoing = hasSellerBubbleColor(el);
        const isRightAligned =
          distFromRight < distFromLeft - 14 && distFromLeft > mainRect.width * 0.16;

        let role;
        if (isKnownSellerText || isColoredOutgoing || isRightAligned) {
          role = "seller";
        } else {
          // Skip centered system banners / notices that sit far from both edges
          if (
            distFromLeft > mainRect.width * 0.35 &&
            Math.abs(distFromLeft - distFromRight) < 24
          ) {
            continue;
          }
          if (distFromLeft > mainRect.width * 0.48) {
            continue;
          }
          role = "buyer";
        }

        const sig = `${Math.round(r.top)}::${role}::${txt}`;
        if (seen.has(sig)) continue;
        seen.add(sig);

        out.push({ role, text: txt, top: r.top });
      }
      return out;
    };

    let messages = extractFromNodes(false);
    // Facebook's "Send a quick response" card in Marketplace popups often pushes the buyer's
    // message above mainRect.top + 50. Retry allowing scrolled-up messages inside the popup.
    if (messages.length === 0) {
      messages = extractFromNodes(true);
    }

    messages.sort((a, b) => a.top - b.top);
    const containerText = (main.textContent || "").toLowerCase();
    // If Facebook shows "Send a quick response" with no visible seller reply yet, treat it as an
    // unanswered availability inquiry so the AI seller still replies instead of stalling.
    if (messages.length === 0 && containerText.includes("send a quick response")) {
      messages.push({ role: "buyer", text: "Is this still available?", top: 0 });
    }
    if (messages.length === 0) return { messages: [], latestIncoming: null, containerText };

    const lastMsg = messages[messages.length - 1];
    if (lastMsg.role !== "buyer") {
      return { messages, latestIncoming: null, containerText };
    }

    const headerSig = containerText.slice(0, 80).replace(/\s+/g, " ").trim();
    const prevMsg = messages.length >= 2 ? messages[messages.length - 2] : null;
    const prevSig = prevMsg ? `${prevMsg.role}:${prevMsg.text.slice(0, 40)}` : "start";
    const threadKey = `${window.location.pathname}::${headerSig}::n${messages.length}::${prevSig}::${lastMsg.text}`;
    return {
      messages,
      latestIncoming: { text: lastMsg.text, threadKey },
      containerText,
    };
  }

  function getFullPopupText(composer, fallbackText = "") {
    if (!composer) return fallbackText;
    let popup = findChatContainer(composer);
    let cur = popup;
    for (let i = 0; i < 6 && cur && cur !== document.body; i++) {
      if (cur.querySelector('[aria-label*="Close chat" i]')) {
        popup = cur;
        break;
      }
      cur = cur.parentElement;
    }
    const txt = (popup?.textContent || "").toLowerCase();
    return txt || fallbackText;
  }

  function getActiveThreadKey(composer) {
    const path = window.location.pathname;
    if (!path.startsWith("/marketplace/inbox") || !composer) {
      return path;
    }
    // Walk up to the full floating chat popup (including its header bar with the buyer's name)
    let popup = findChatContainer(composer);
    let cur = popup;
    for (let i = 0; i < 6 && cur && cur !== document.body; i++) {
      if (cur.querySelector('[aria-label*="Close chat" i]')) {
        popup = cur;
        break;
      }
      cur = cur.parentElement;
    }
    if (!popup || popup === document.body) return path;
    const header =
      popup.querySelector("h1, h2, h3, h4, a[role='link'] span, span[dir='auto']")?.textContent ||
      "";
    const normHeader = normText(header).slice(0, 60);
    return normHeader ? `${path}::${normHeader}` : path;
  }

  function dispatchRealClickAt(x, y, fallbackEl) {
    const target = document.elementFromPoint(x, y) || fallbackEl;
    if (!target) return false;
    const pointerOpts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: 1,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
    };
    const mouseOpts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: 1,
    };
    try {
      target.dispatchEvent(new PointerEvent("pointerdown", pointerOpts));
    } catch {
      // ignore if PointerEvent unavailable
    }
    target.dispatchEvent(new MouseEvent("mousedown", mouseOpts));
    try {
      target.dispatchEvent(new PointerEvent("pointerup", { ...pointerOpts, buttons: 0 }));
    } catch {
      // ignore
    }
    target.dispatchEvent(new MouseEvent("mouseup", { ...mouseOpts, buttons: 0 }));
    target.dispatchEvent(new MouseEvent("click", { ...mouseOpts, buttons: 0 }));
    if (typeof target.click === "function") {
      target.click();
    }
    return true;
  }

  function closeOpenChatPopup() {
    if (!window.location.pathname.startsWith("/marketplace/inbox")) return false;
    let closed = false;
    const closeBtns = Array.from(
      document.querySelectorAll(
        '[aria-label*="Close chat" i], [aria-label*="Close tab" i], [aria-label="Close" i]'
      )
    ).filter((btn) => {
      if (!isVisible(btn)) return false;
      const r = btn.getBoundingClientRect();
      // Floating chat popup lives in the right half of the viewport
      return r.left > window.innerWidth * 0.45 && r.top > 50;
    });
    for (const btn of closeBtns) {
      const r = btn.getBoundingClientRect();
      dispatchRealClickAt(r.left + r.width / 2, r.top + r.height / 2, btn);
      closed = true;
    }
    const composer = findComposer();
    if (composer) {
      try {
        composer.focus();
        composer.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            keyCode: 27,
            which: 27,
            bubbles: true,
            cancelable: true,
          })
        );
        closed = true;
      } catch {
        // ignore
      }
    }
    return closed;
  }

  function hasBlueUnreadDot(el) {
    const nodes = el.querySelectorAll("div, span");
    for (const n of nodes) {
      const r = n.getBoundingClientRect();
      if (r.width >= 4 && r.width <= 16 && r.height >= 4 && r.height <= 16) {
        const bg = window.getComputedStyle(n).backgroundColor || "";
        const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (m) {
          const red = parseInt(m[1], 10);
          const blue = parseInt(m[3], 10);
          if (blue - red > 50) return true;
        }
      }
    }
    return false;
  }

  function triggerClick(el, fallbackEl) {
    const target = el || fallbackEl;
    if (!target) return;
    try {
      target.scrollIntoView({ block: "center", behavior: "instant" });
    } catch {
      // ignore
    }
    const r = target.getBoundingClientRect();
    if (r.width > 4 && r.height > 4) {
      // Click slightly left-of-center on the row (where buyer name / item title text sits)
      const x = Math.min(window.innerWidth - 10, Math.max(10, r.left + Math.min(r.width * 0.35, 180)));
      const y = Math.min(window.innerHeight - 10, Math.max(10, r.top + r.height / 2));
      dispatchRealClickAt(x, y, target);
    } else {
      target.click();
    }
  }

  function clickNextThreadToCheck(listings = []) {
    const now = Date.now();
    if (now - lastUnreadClickAt < 4000) return false;
    // Strictly only open/respond to items published by MovingOn
    if (!Array.isArray(listings) || listings.length === 0) {
      lastScanRowCount = 0;
      return false;
    }

    const isMarketplaceInbox = window.location.pathname.startsWith("/marketplace/inbox");
    let candidates = [];

    if (isMarketplaceInbox) {
      // Find any floating chat popup boxes so we don't scan inside them
      const popupBoxes = Array.from(
        document.querySelectorAll('[aria-label*="Close chat" i]')
      )
        .filter(isVisible)
        .map((btn) => {
          let p = btn.parentElement;
          for (let i = 0; i < 8 && p && p !== document.body; i++) {
            const r = p.getBoundingClientRect();
            if (r.width >= 260 && r.width <= window.innerWidth * 0.55 && r.height >= 260) {
              return p;
            }
            p = p.parentElement;
          }
          return null;
        })
        .filter(Boolean);

      const seenRows = new Set();
      const addRowFromNode = (node, isDot = false) => {
        let row = node?.parentElement;
        for (let i = 0; i < 10 && row && row !== document.body; i++) {
          const r = row.getBoundingClientRect();
          if (r.width >= 240 && r.height >= 48 && r.height <= 170) {
            break;
          }
          row = row.parentElement;
        }
        if (!row || row === document.body) return;
        if (row.closest('[role="navigation"]')) return;
        if (popupBoxes.some((pb) => pb.contains(row))) return;
        const rr = row.getBoundingClientRect();
        if (rr.top < 50) return;
        if (seenRows.has(row)) {
          if (isDot) row._movingonHasDot = true;
          return;
        }
        seenRows.add(row);
        row._movingonHasDot = isDot;
        row._movingonClickTarget = row;
        candidates.push(row);
      };

      // Pass A: Find every visible blue unread dot directly on the page (bulletproof on /marketplace/inbox)
      const allSmallNodes = document.querySelectorAll("div, span");
      for (const n of allSmallNodes) {
        if (n.closest('[role="navigation"]')) continue;
        if (popupBoxes.some((pb) => pb.contains(n))) continue;
        const r = n.getBoundingClientRect();
        if (r.top < 55) continue;
        if (r.width >= 5 && r.width <= 15 && r.height >= 5 && r.height <= 15) {
          const bg = window.getComputedStyle(n).backgroundColor || "";
          const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
          if (m) {
            const red = parseInt(m[1], 10);
            const blue = parseInt(m[3], 10);
            if (blue - red > 50) {
              addRowFromNode(n, true);
            }
          }
        }
      }

      // Pass B: Walk all text nodes for "waiting for your response", "sent you a message", or "·"
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let textNode;
      while ((textNode = walker.nextNode())) {
        const raw = (textNode.nodeValue || "").replace(/\s+/g, " ").trim();
        if (raw.length < 4 || raw.length > 200) continue;
        const tl = raw.toLowerCase();
        if (
          raw.includes("·") ||
          raw.includes("•") ||
          tl.includes("waiting for your response") ||
          tl.includes("sent you a message")
        ) {
          const el = textNode.parentElement;
          if (!el || !isVisible(el)) continue;
          if (el.closest('[role="navigation"]')) continue;
          if (popupBoxes.some((pb) => pb.contains(el))) continue;
          const r = el.getBoundingClientRect();
          if (r.top < 55) continue;
          addRowFromNode(el, false);
        }
      }
      log(`Marketplace inbox scan found ${candidates.length} rows`);
    } else {
      const navContainers = [
        document.querySelector('div[aria-label*="Chats" i]'),
        document.querySelector('div[aria-label*="Marketplace" i]'),
        document.querySelector('div[role="grid"]'),
        document.body,
      ].filter(Boolean);

      for (const container of navContainers) {
        const found = Array.from(
          container.querySelectorAll(
            'a[href*="/messages/t/"], a[href*="/marketplace/inbox"], div[role="row"], div[role="listitem"]'
          )
        ).filter(isVisible);
        if (found.length > 0) {
          candidates = found;
          break;
        }
      }
    }

    lastScanRowCount = candidates.length;

    for (const item of candidates) {
      const link =
        item.tagName === "A"
          ? item
          : item.querySelector('a[role="link"], div[role="button"]') || item;
      const href = link.getAttribute("href") || "";
      const normPath = (p) => {
        try {
          return new URL(p, window.location.origin).pathname.replace(/\/+$/, "");
        } catch {
          return (p || "").split("?")[0].replace(/\/+$/, "");
        }
      };
      if (!isMarketplaceInbox && href && normPath(href) === normPath(window.location.pathname)) {
        continue;
      }

      const rowText = (item.textContent || "").replace(/\s+/g, " ").trim();
      const aria = (
        item.getAttribute("aria-label") ||
        link.getAttribute("aria-label") ||
        ""
      ).toLowerCase();
      const threadId = href || aria || rowText.slice(0, 80);
      if (!threadId) continue;

      const hasUnreadAria =
        aria.includes("unread") ||
        Boolean(
          item.querySelector(
            '[aria-label*="unread" i], [aria-label*="Mark as read" i]'
          )
        );

      let boldSpanCount = 0;
      const spans = item.querySelectorAll("span");
      for (const s of spans) {
        if (s.children.length > 0) continue;
        const weight = parseInt(
          window.getComputedStyle(s).fontWeight || "400",
          10
        );
        const t = (s.textContent || "").trim();
        if (weight >= 600 && t.length > 2 && !t.includes("Marketplace")) {
          boldSpanCount++;
        }
      }
      // On Marketplace Inbox, EVERY row's title ("Name · Item") is bold even when read;
      // unread rows have >= 2 bold text spans (title + preview) OR a blue unread dot.
      const hasBoldText = isMarketplaceInbox ? boldSpanCount >= 2 : boldSpanCount >= 1;

      const clickTarget = item._movingonClickTarget || link;
      const hasUnreadDot = Boolean(item._movingonHasDot) || (isMarketplaceInbox ? hasBlueUnreadDot(item) : false);
      const rowLower = rowText.toLowerCase();
      const hasWaitingPrompt =
        rowLower.includes("waiting for your response") ||
        rowLower.includes("sent you a message about your listing");

      const matchesListing = Boolean(findMatchingListing(rowText + " " + aria, listings));
      const lastChecked = checkedThreads.get(threadId) || 0;

      // On /marketplace/inbox every row is a Marketplace buyer thread — allow opening unread/waiting rows
      // even if Facebook truncated the listing title or localStorage listings are stale.
      const allowedToOpen = isMarketplaceInbox
        ? true
        : matchesListing || aria.includes("marketplace") || rowLower.includes("marketplace");

      if (!allowedToOpen) continue;

      // Only open unread / waiting threads for MovingOn listings.
      // Once all unread chats are answered, stop opening chats and wait for new messages.
      if (hasUnreadAria || hasBoldText || hasUnreadDot || hasWaitingPrompt) {
        if (now - lastChecked >= 45000) {
          lastUnreadClickAt = now;
          checkedThreads.set(threadId, now);
          log("Opening unread MovingOn listing thread:", href || aria || rowText.slice(0, 40));
          showPill(`MovingOn AI Seller: Opening ${rowText.slice(0, 24)}...`);
          const hadPopup = closeOpenChatPopup();
          if (hadPopup && isMarketplaceInbox) {
            setTimeout(() => triggerClick(clickTarget, link), 450);
          } else {
            triggerClick(clickTarget, link);
          }
          return true;
        }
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

    let landedText = (composer.textContent || "").replace(/\s+/g, " ").trim();
    // Fallback for unfocused/background tabs where isolated-world execCommand returns false:
    // use MAIN-world Lexical beforeinput / paste insertion via background.js
    if (!landedText) {
      try {
        await new Promise((resolve) => {
          chrome.runtime.sendMessage(
            { type: "INSERT_MESSENGER_TEXT", text: replyText },
            resolve
          );
        });
        await sleep(300);
        landedText = (composer.textContent || "").replace(/\s+/g, " ").trim();
      } catch {
        // ignore
      }
    }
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
      await sleep(500);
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
        return (
          r.top >= composerRect.top - 40 &&
          r.bottom <= composerRect.bottom + 40 &&
          r.left >= composerRect.right - 35
        );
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

    // Wait up to 1.2s for Lexical to finish committing and clearing the composer
    for (let i = 0; i < 6; i++) {
      if ((composer.textContent || "").trim().length === 0) break;
      await sleep(200);
    }

    const cleared = (composer.textContent || "").trim().length === 0;
    log("Message sent (composer cleared):", cleared);
    return cleared;
  }

  async function executeReplyNow(threadPath, expectedThreadKey = null) {
    if (isReplying) return;
    if (typeof chrome === "undefined" || !chrome.runtime?.id) return;

    let storage;
    try {
      storage = await chrome.storage.local.get([
        "movingon_ai_seller_enabled",
        "movingon_ai_seller_context",
        "movingon_replied_keys",
        "movingon_sent_texts",
      ]);
    } catch {
      showPill("MovingOn AI Seller: Refresh page to reconnect");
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
    if (expectedThreadKey && latestIncoming.threadKey !== expectedThreadKey) {
      return;
    }
    const liveThreadPath = getActiveThreadKey(composer) || threadPath;

    if (
      repliedKeys.has(latestIncoming.threadKey) ||
      savedKeys.includes(latestIncoming.threadKey)
    ) {
      repliedKeys.add(latestIncoming.threadKey);
      return;
    }

    const ctx = storage?.movingon_ai_seller_context || {};
    const pageText = getFullPopupText(
      composer,
      containerText || (document.querySelector('div[role="main"]')?.textContent || "").toLowerCase()
    );
    const listings = Array.isArray(ctx?.listings) ? ctx.listings : [];
    const matchedListing =
      findMatchingListing(pageText, listings) ||
      (isMarketplaceContextText(pageText)
        ? {
            title: extractListingTitleFromChat(pageText),
            condition: "good",
            price: 0,
          }
        : null);
    if (!matchedListing) {
      log("Skipping non-Marketplace thread (no matching listing)");
      checkedThreads.set(threadPath, Date.now());
      return;
    }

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
          lastReplySentByThread.set(liveThreadPath, Date.now());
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
          checkedThreads.set(liveThreadPath, Date.now());
          setTimeout(() => {
            closeOpenChatPopup();
            setTimeout(() => void checkAndReply(), 700);
          }, 1500);
        } else {
          failedAttempts.set(latestIncoming.threadKey, Date.now());
          showPill("MovingOn AI Seller: Could not type in box");
        }
      } else {
        log("API error:", resp?.error);
        failedAttempts.set(latestIncoming.threadKey, Date.now());
        const shortErr = String(resp?.error || "API error").replace(/^Error:\s*/i, "").slice(0, 48);
        showPill(`MovingOn AI Seller: ${shortErr}`);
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
        "movingon_ai_seller_context",
        "movingon_replied_keys",
        "movingon_sent_texts",
      ]);
    } catch {
      showPill("MovingOn AI Seller: Refresh page to reconnect");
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

    const listings = Array.isArray(storage?.movingon_ai_seller_context?.listings)
      ? storage.movingon_ai_seller_context.listings
      : [];
    if (listings.length === 0) {
      if (Date.now() - lastContextPullAt > 8000) {
        lastContextPullAt = Date.now();
        showPill("MovingOn AI Seller: Syncing listings...");
        chrome.runtime.sendMessage({ type: "PULL_AI_SELLER_CONTEXT" }, (resp) => {
          if (resp?.count > 0) {
            void checkAndReply();
          } else {
            showPill("MovingOn AI Seller: Open MovingOn tab to sync listings");
          }
        });
      }
      return;
    } else if (Date.now() - lastContextPullAt > 180_000) {
      // Periodically refresh listings & pickup dates in the background every 3 minutes
      lastContextPullAt = Date.now();
      chrome.runtime.sendMessage({ type: "PULL_AI_SELLER_CONTEXT" }, () => {});
    }
    const savedKeys = Array.isArray(storage?.movingon_replied_keys)
      ? storage.movingon_replied_keys
      : [];
    const savedSentTexts = Array.isArray(storage?.movingon_sent_texts)
      ? storage.movingon_sent_texts
      : [];

    const composer = findComposer();
    const { messages, latestIncoming, containerText } = composer
      ? extractConversation(composer, savedSentTexts)
      : { messages: [], latestIncoming: null, containerText: "" };

    const threadPath = getActiveThreadKey(composer);
    if (!latestIncoming) {
      if (pendingReply && pendingReply.threadPath === threadPath) {
        clearTimeout(pendingReply.timerId);
        pendingReply = null;
      }
      checkedThreads.set(threadPath, Date.now());
      if (!clickNextThreadToCheck(listings)) {
        const lastRole =
          messages.length > 0 ? messages[messages.length - 1].role : "none";
        showPill(
          `MovingOn AI Seller: Watching (${messages.length} msgs, last: ${lastRole} | ${lastScanRowCount} rows)`
        );
      }
      return;
    }

    // Allow any Marketplace thread (matching a MovingOn listing, or on /marketplace/inbox)
    const fullPopupText = getFullPopupText(composer, containerText);
    if (!findMatchingListing(fullPopupText, listings) && !isMarketplaceContextText(fullPopupText)) {
      checkedThreads.set(threadPath, Date.now());
      if (!clickNextThreadToCheck(listings)) {
        showPill("MovingOn AI Seller: Watching MovingOn listings");
      }
      return;
    }

    if (
      repliedKeys.has(latestIncoming.threadKey) ||
      savedKeys.includes(latestIncoming.threadKey)
    ) {
      repliedKeys.add(latestIncoming.threadKey);
      checkedThreads.set(threadPath, Date.now());
      if (!clickNextThreadToCheck(listings)) {
        showPill("MovingOn AI Seller: Watching inbox");
      }
      return;
    }

    const lastSentAt = lastReplySentByThread.get(threadPath) || 0;
    if (Date.now() - lastSentAt < 20000) {
      return;
    }

    const lastFail = failedAttempts.get(latestIncoming.threadKey) || 0;
    if (Date.now() - lastFail < 20000) return;

    // Schedule ~8-12 second natural human delay before replying
    if (
      pendingReply &&
      pendingReply.threadKey === latestIncoming.threadKey
    ) {
      if (Date.now() >= pendingReply.fireAt) {
        clearTimeout(pendingReply.timerId);
        const duePath = pendingReply.threadPath;
        const dueKey = pendingReply.threadKey;
        pendingReply = null;
        await executeReplyNow(duePath, dueKey);
        return;
      }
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

    const delayMs = 8000 + Math.floor(Math.random() * 4000); // 8–12 seconds
    const fireAt = Date.now() + delayMs;
    const scheduledKey = latestIncoming.threadKey;
    log(`New buyer message detected. Scheduling reply in ${Math.round(delayMs / 1000)}s:`, latestIncoming.text);
    showPill(`MovingOn AI Seller: Replying in ${Math.round(delayMs / 1000)}s...`);

    const timerId = setTimeout(() => {
      pendingReply = null;
      void executeReplyNow(threadPath, scheduledKey);
    }, delayMs);

    pendingReply = {
      threadPath,
      threadKey: scheduledKey,
      buyerText: latestIncoming.text,
      fireAt,
      timerId,
    };
  }

  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === "PING_AI_SELLER_CHECK") {
        void checkAndReply();
        sendResponse({
          ok: true,
          busy: Boolean(isReplying || pendingReply),
          isMarketplaceInbox: window.location.pathname.startsWith("/marketplace/inbox"),
          hasOpenPopup: Boolean(findComposer()),
          idleMs: Date.now() - lastUserActivityAt,
        });
        return true;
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
