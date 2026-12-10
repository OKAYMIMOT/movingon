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
          target.click();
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

  showPill(`MovingOn: Unlisting ${titles.length} post${titles.length > 1 ? "s" : ""}...`);
  await sleep(1800);

  let removedCount = 0;
  for (const targetTitle of titles) {
    const lowerTarget = targetTitle.toLowerCase().trim();
    // Find a listing row containing the title text
    const allSpans = Array.from(document.querySelectorAll("span, a"));
    const titleEl = allSpans.find((el) => {
      if (!isVisible(el)) return false;
      const txt = (el.textContent || "").trim().toLowerCase();
      return txt === lowerTarget || (txt.length > 4 && txt.includes(lowerTarget));
    });
    if (!titleEl) continue;

    titleEl.scrollIntoView({ block: "center" });
    await sleep(250);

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

    moreBtn.click();
    if (await waitAndClickMenuOrButton(["delete listing", "delete"], 3500)) {
      // Wait for the visible "Delete listing" confirmation dialog to appear
      let confirmDialog = null;
      const dlgStart = Date.now();
      while (Date.now() - dlgStart < 3500 && !confirmDialog) {
        await sleep(150);
        const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(isVisible);
        confirmDialog =
          dialogs.find((d) => (d.textContent || "").toLowerCase().includes("delete")) ||
          dialogs[dialogs.length - 1] ||
          null;
      }

      const searchRoot = confirmDialog || document;
      const clickedDelete = await waitAndClickMenuOrButton(["delete", "confirm", "yes"], 3500, searchRoot);
      if (clickedDelete) {
        // Wait for the confirmation dialog to close before moving to the next item
        const closeStart = Date.now();
        while (Date.now() - closeStart < 4000) {
          const stillOpen = Array.from(document.querySelectorAll('[role="dialog"]')).some(
            (d) => isVisible(d) && (d.textContent || "").toLowerCase().includes("delete")
          );
          if (!stillOpen) break;
          await sleep(200);
        }
        removedCount += 1;
        showPill(`MovingOn: Deleted ${removedCount}/${titles.length}...`);
        await sleep(800);
      }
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
