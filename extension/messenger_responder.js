(function runMovingOnAiSeller() {
  if (window.__movingonAiSellerActive) return;
  window.__movingonAiSellerActive = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const repliedKeys = new Set();
  let isReplying = false;

  function showPill(text, isDone = false) {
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
    ).filter(isVisible);
    return boxes[boxes.length - 1] || null;
  }

  function getLatestIncomingBuyerMessage() {
    const main = document.querySelector('div[role="main"]') || document.body;
    const mainRect = main.getBoundingClientRect();
    const midX = mainRect.left + mainRect.width * 0.52;

    // Facebook Messenger message bubbles are typically div[dir="auto"] inside rows
    const candidates = Array.from(
      main.querySelectorAll('div[role="row"] div[dir="auto"], div[data-scope="messages_table"] div[dir="auto"]')
    ).filter((el) => {
      if (!isVisible(el)) return false;
      if (el.closest('[role="textbox"]')) return false;
      const txt = (el.textContent || "").trim();
      if (!txt || txt.length < 2 || txt.length > 600) return false;
      // Ignore timestamps / status labels
      if (/^(sent|delivered|seen|active|today|yesterday|\d{1,2}:\d{2}\s*(am|pm)?)$/i.test(txt)) {
        return false;
      }
      return true;
    });

    if (candidates.length === 0) return null;

    // Check the very last message bubble in the thread:
    // Incoming buyer messages are aligned on the LEFT half; seller's own messages are on the RIGHT half.
    const lastEl = candidates[candidates.length - 1];
    const lastRect = lastEl.getBoundingClientRect();
    if (lastRect.left > midX) {
      // Last message is from us (the seller) -> do not reply again
      return null;
    }

    const text = (lastEl.textContent || "").trim();
    const threadKey = `${window.location.pathname}::${text}`;
    return { text, threadKey };
  }

  async function sendReplyInMessenger(replyText) {
    const composer = findComposer();
    if (!composer) return false;

    composer.focus();
    await sleep(100);
    // Insert text cleanly into Facebook's Lexical/Draft.js contenteditable composer
    document.execCommand("selectAll", false, null);
    document.execCommand("insertText", false, replyText);
    composer.dispatchEvent(new InputEvent("input", { bubbles: true, data: replyText, inputType: "insertText" }));
    await sleep(250);

    // Try clicking the Send button first, then Enter fallback
    const sendBtn = Array.from(
      document.querySelectorAll('div[role="button"][aria-label*="Send" i], button[aria-label*="Send" i]')
    ).find(isVisible);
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
    return true;
  }

  async function checkAndReply() {
    if (isReplying) return;
    const composer = findComposer();
    if (!composer) return;

    const incoming = getLatestIncomingBuyerMessage();
    if (!incoming || repliedKeys.has(incoming.threadKey)) return;

    const storage = await chrome.storage.local.get([
      "movingon_ai_seller_context",
      "movingon_replied_keys",
    ]);
    const ctx = storage?.movingon_ai_seller_context;
    const savedKeys = Array.isArray(storage?.movingon_replied_keys)
      ? storage.movingon_replied_keys
      : [];
    if (savedKeys.includes(incoming.threadKey)) {
      repliedKeys.add(incoming.threadKey);
      return;
    }

    // Match the thread header/page text to one of our MovingOn listings
    const pageText = (document.querySelector('div[role="main"]')?.textContent || "").toLowerCase();
    const listings = Array.isArray(ctx?.listings) ? ctx.listings : [];
    const matchedListing =
      listings.find((l) => l.title && pageText.includes(l.title.toLowerCase())) ||
      listings[0] || {
        title: "Marketplace Item",
        condition: "good",
        price: 0,
      };

    isReplying = true;
    repliedKeys.add(incoming.threadKey);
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
              buyerMessage: incoming.text,
              history: [],
            },
          },
          resolve
        );
      });

      const replyText = resp?.data?.reply;
      if (replyText) {
        const sent = await sendReplyInMessenger(replyText);
        if (sent) {
          const nextKeys = [...savedKeys.slice(-50), incoming.threadKey];
          chrome.storage.local.set({ movingon_replied_keys: nextKeys });
          showPill("MovingOn AI Seller: ✓ Replied to buyer", true);
        }
      } else {
        showPill("MovingOn AI Seller: Active");
      }
    } catch {
      showPill("MovingOn AI Seller: Active");
    } finally {
      isReplying = false;
    }
  }

  showPill("MovingOn AI Seller: Active");
  const observer = new MutationObserver(() => {
    void checkAndReply();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  setInterval(() => {
    void checkAndReply();
  }, 4000);
})();
