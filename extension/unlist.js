(async function runMovingOnUnlist() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const response = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "GET_UNLIST_JOB" }, resolve);
  });
  const targetTitle = response?.title;
  const unlistAll = Boolean(response?.unlistAll);
  const index = response?.index || 1;
  const total = response?.total || 1;
  const jobKey = response?.key || targetTitle;
  if (!targetTitle) return;

  if (window.__movingonUnlistKey === jobKey) return;
  window.__movingonUnlistKey = jobKey;

  function showPill(text, isDone = false) {
    let pill = document.getElementById("movingon-autoposter-pill");
    if (!pill) {
      pill = document.createElement("div");
      pill.id = "movingon-autoposter-pill";
      Object.assign(pill.style, {
        position: "fixed",
        bottom: "20px",
        right: "20px",
        zIndex: "2147483647",
        padding: "10px 16px",
        borderRadius: "999px",
        fontFamily: '-apple-system, BlinkMacSystemFont, "Inter", sans-serif',
        fontSize: "13px",
        fontWeight: "600",
        boxShadow: "0 8px 28px rgba(0,0,0,0.22)",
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

  function fullClick(el) {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + rect.height / 2);
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
    el.dispatchEvent(new PointerEvent("pointerdown", { ...opts, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 1 }));
    el.dispatchEvent(new MouseEvent("mousedown", { ...opts, buttons: 1 }));
    el.dispatchEvent(new PointerEvent("pointerup", { ...opts, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 0 }));
    el.dispatchEvent(new MouseEvent("mouseup", { ...opts, buttons: 0 }));
    el.click();
  }

  function clickMenuOrButton(keywords, root = document) {
    const els = Array.from(
      root.querySelectorAll('div[role="menuitem"], div[role="button"], button, a, span')
    );
    for (const kw of keywords) {
      const lower = kw.toLowerCase();
      for (const el of els) {
        if (!isVisible(el)) continue;
        const txt = (el.textContent || "").trim().toLowerCase();
        const aria = (el.getAttribute("aria-label") || "").trim().toLowerCase();
        if (txt === lower || aria === lower) {
          const target = el.closest('[role="menuitem"], [role="button"], button') || el;
          fullClick(target);
          return true;
        }
      }
    }
    return false;
  }

  async function waitAndClickMenuOrButton(keywords, timeoutMs = 3500, root = document) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (clickMenuOrButton(keywords, root)) return true;
      await sleep(150);
    }
    return false;
  }

  function normalizeTitle(str) {
    return (str || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  }

  function findListingTitleEl(targetTitle) {
    const normTarget = normalizeTitle(targetTitle);
    const targetWords = normTarget.split(" ").filter((w) => w.length > 2);
    const mainRoot = document.querySelector('div[role="main"]') || document;
    const allSpans = Array.from(mainRoot.querySelectorAll("span, a")).filter((el) => {
      if (!isVisible(el)) return false;
      // Ignore the right-hand "Promote your listings" ad preview column
      const rect = el.getBoundingClientRect();
      if (rect.left > window.innerWidth * 0.72) return false;
      return true;
    });

    // Pass 1: exact or direct substring match
    const direct = allSpans.find((el) => {
      const txt = normalizeTitle(el.textContent);
      if (!txt || txt.length < 3) return false;
      return (
        txt === normTarget ||
        (normTarget.length > 4 && txt.includes(normTarget)) ||
        (txt.length >= 8 && normTarget.includes(txt))
      );
    });
    if (direct) return direct;

    // Pass 2: strong word-overlap match (handles truncated Facebook titles)
    if (targetWords.length >= 2) {
      return allSpans.find((el) => {
        const txt = normalizeTitle(el.textContent);
        if (!txt || txt.length < 4 || txt.length > 120) return false;
        const hits = targetWords.filter((w) => txt.includes(w)).length;
        return hits >= Math.min(2, targetWords.length);
      });
    }
    return null;
  }

  function findFirstActiveListingMoreBtn() {
    const mainRoot = document.querySelector('div[role="main"]') || document;
    const moreBtns = Array.from(
      mainRoot.querySelectorAll(
        'div[aria-label*="More" i], button[aria-label*="More" i], div[aria-label*="actions" i]'
      )
    ).filter((el) => {
      if (!isVisible(el)) return false;
      const rect = el.getBoundingClientRect();
      // Only target listing cards in the main column (exclude left sidebar & right ad preview)
      if (rect.left < window.innerWidth * 0.18 || rect.left > window.innerWidth * 0.72) return false;
      return true;
    });
    return moreBtns[0] || null;
  }

  showPill(
    unlistAll
      ? `Unlisting item #${index}...`
      : `[${index}/${total}] Unlisting "${targetTitle}"...`
  );

  // Wait up to 8s for Facebook's Selling page listings to finish rendering
  let titleEl = null;
  let fallbackMoreBtn = null;
  const loadStart = Date.now();
  while (Date.now() - loadStart < 8000) {
    if (targetTitle !== "__ANY_ACTIVE_LISTING__") {
      titleEl = findListingTitleEl(targetTitle);
      if (titleEl) break;
    }
    if (unlistAll) {
      fallbackMoreBtn = findFirstActiveListingMoreBtn();
      if (fallbackMoreBtn && (targetTitle === "__ANY_ACTIVE_LISTING__" || Date.now() - loadStart > 2200)) {
        break;
      }
    }
    await sleep(400);
  }

  let moreBtn = null;
  if (titleEl) {
    titleEl.scrollIntoView({ block: "center" });
    await sleep(300);
    let container = titleEl.parentElement;
    for (let depth = 0; depth < 10 && container; depth++) {
      moreBtn = container.querySelector(
        'div[aria-label*="More" i], button[aria-label*="More" i], div[aria-label*="actions" i]'
      );
      if (moreBtn && isVisible(moreBtn)) break;
      moreBtn = null;
      container = container.parentElement;
    }
  }
  if (!moreBtn && unlistAll) {
    moreBtn = fallbackMoreBtn || findFirstActiveListingMoreBtn();
  }

  if (!moreBtn) {
    showPill("✓ All listings unlisted!", true);
    chrome.runtime.sendMessage({ type: "UNLIST_ITEM_DONE", noneLeft: unlistAll });
    return;
  }

  moreBtn.scrollIntoView({ block: "center" });
  await sleep(250);
  fullClick(moreBtn);
  let clickedDeleteMenu = await waitAndClickMenuOrButton(["delete listing", "delete"], 2500);
  if (!clickedDeleteMenu) {
    fullClick(moreBtn);
    clickedDeleteMenu = await waitAndClickMenuOrButton(["delete listing", "delete"], 2500);
  }
  if (clickedDeleteMenu) {
    const clickInMain = (targets) =>
      new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: "CLICK_FB_DELETE_CONFIRM", targets }, resolve);
      });

    const hasActiveDeleteModal = () =>
      Array.from(document.querySelectorAll('[role="dialog"]')).some((d) => {
        if (!isVisible(d)) return false;
        const t = (d.textContent || "").toLowerCase();
        return (
          t.includes("are you sure") ||
          t.includes("prefer not to answer") ||
          t.includes("rather not answer") ||
          t.includes("why are you") ||
          t.includes("did you sell") ||
          (t.includes("cancel") && t.includes("delete"))
        );
      });

    const waitStart = Date.now();
    while (Date.now() - waitStart < 3000 && !hasActiveDeleteModal()) {
      await sleep(150);
    }

    // Drive through ALL deletion popups (Delete -> Prefer not to answer -> Confirm/Next/Delete)
    const flowStart = Date.now();
    while (Date.now() - flowStart < 12000) {
      if (!hasActiveDeleteModal()) {
        await sleep(500);
        if (!hasActiveDeleteModal()) break;
      }
      await clickInMain(["prefer not to answer", "i'd rather not answer", "rather not answer"]);
      await sleep(250);
      await clickInMain(["delete", "confirm", "next", "submit", "done"]);
      await sleep(600);
    }
  }

  showPill(
    unlistAll
      ? `✓ Unlisted #${index}! Checking next...`
      : index < total
        ? `[${index}/${total}] ✓ Unlisted! Next...`
        : `[${index}/${total}] ✓ All ${total} unlisted!`,
    true
  );
  chrome.runtime.sendMessage({ type: "UNLIST_ITEM_DONE", noneLeft: false });
})();
