(async function runMovingOnUnlist() {
  if (window.__movingonUnlistRunning) return;
  window.__movingonUnlistRunning = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const response = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "GET_UNLIST_JOB" }, resolve);
  });
  const titles = response?.titles || [];
  if (!Array.isArray(titles) || titles.length === 0) return;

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
    const allSpans = Array.from(document.querySelectorAll("span, a")).filter(isVisible);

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

  showPill(`MovingOn: Loading your listings to unlist ${titles.length} post${titles.length > 1 ? "s" : ""}...`);

  // Wait up to 10s for Facebook's Selling page listings to finish rendering
  const loadStart = Date.now();
  while (Date.now() - loadStart < 10000) {
    const hasMoreBtn = Array.from(
      document.querySelectorAll('div[aria-label*="More" i], button[aria-label*="More" i], div[aria-label*="actions" i]')
    ).some(isVisible);
    const hasAnyMatch = titles.some((t) => Boolean(findListingTitleEl(t)));
    if (hasAnyMatch || (hasMoreBtn && Date.now() - loadStart > 2200)) break;
    await sleep(400);
  }

  let removedCount = 0;
  for (const targetTitle of titles) {
    // Poll up to 4s for the next listing card to be present after FB re-renders the list
    let titleEl = null;
    const findStart = Date.now();
    while (Date.now() - findStart < 4000 && !titleEl) {
      titleEl = findListingTitleEl(targetTitle);
      if (!titleEl) await sleep(300);
    }
    if (!titleEl) continue;

    titleEl.scrollIntoView({ block: "center" });
    await sleep(350);

    // Walk up to the listing card and click its "..." more options button
    let container = titleEl.parentElement;
    let moreBtn = null;
    for (let depth = 0; depth < 10 && container; depth++) {
      moreBtn = container.querySelector(
        'div[aria-label*="More" i], button[aria-label*="More" i], div[aria-label*="actions" i]'
      );
      if (moreBtn && isVisible(moreBtn)) break;
      moreBtn = null;
      container = container.parentElement;
    }
    if (!moreBtn) continue;

    moreBtn.scrollIntoView({ block: "center" });
    await sleep(250);
    fullClick(moreBtn);
    let clickedDeleteMenu = await waitAndClickMenuOrButton(["delete listing", "delete"], 2500);
    if (!clickedDeleteMenu) {
      // Retry clicking "..." once more in case FB closed/ignored the first click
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

      // Wait briefly for the first confirmation dialog to appear
      const waitStart = Date.now();
      while (Date.now() - waitStart < 3000 && !hasActiveDeleteModal()) {
        await sleep(150);
      }

      // Drive through ALL deletion popups (Confirm Delete -> Reason "Prefer not to answer" -> Confirm/Next/Delete)
      const flowStart = Date.now();
      while (Date.now() - flowStart < 12000) {
        if (!hasActiveDeleteModal()) {
          // Double-check after 500ms in case step 2 modal is transitioning in
          await sleep(500);
          if (!hasActiveDeleteModal()) break;
        }

        // If FB asks for a reason ("Why are you deleting..." / "Did you sell..."), click "Prefer not to answer" first
        await clickInMain(["prefer not to answer", "i'd rather not answer", "rather not answer"]);
        await sleep(250);

        // Click the primary confirmation button ("Delete", "Confirm", "Next", "Submit", "Done")
        await clickInMain(["delete", "confirm", "next", "submit", "done"]);
        await sleep(600);
      }

      removedCount += 1;
      showPill(`MovingOn: Deleted ${removedCount}/${titles.length}...`);
      // Wait for Facebook to remove the deleted card and re-render remaining listings
      await sleep(1600);
    }
  }

  showPill(
    removedCount > 0
      ? `✓ Unlisted ${removedCount} Facebook Marketplace post${removedCount > 1 ? "s" : ""}`
      : "MovingOn: No matching active Facebook posts found",
    true
  );
  setTimeout(() => {
    chrome.runtime.sendMessage({ type: "UNLIST_COMPLETE" });
  }, 800);
})();
