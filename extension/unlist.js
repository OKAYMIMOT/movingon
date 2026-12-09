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

  function clickMenuOrButton(keywords) {
    const els = Array.from(
      document.querySelectorAll('div[role="menuitem"], div[role="button"], button, span')
    );
    for (const kw of keywords) {
      const lower = kw.toLowerCase();
      for (const el of els) {
        if (el.offsetParent === null) continue;
        const txt = (el.textContent || "").trim().toLowerCase();
        const aria = (el.getAttribute("aria-label") || "").trim().toLowerCase();
        if (txt === lower || aria === lower) {
          el.click();
          return true;
        }
      }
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
      if (el.offsetParent === null) return false;
      const txt = (el.textContent || "").trim().toLowerCase();
      return txt === lowerTarget || (txt.length > 4 && txt.includes(lowerTarget));
    });
    if (!titleEl) continue;

    // Walk up to the listing card and click its "..." more options button
    let container = titleEl.parentElement;
    let moreBtn = null;
    for (let depth = 0; depth < 8 && container; depth++) {
      moreBtn = container.querySelector(
        'div[aria-label*="More" i], button[aria-label*="More" i], div[aria-label*="actions" i]'
      );
      if (moreBtn) break;
      container = container.parentElement;
    }
    if (!moreBtn) continue;

    moreBtn.click();
    await sleep(700);
    if (clickMenuOrButton(["delete listing", "delete"])) {
      await sleep(700);
      // Confirm delete modal
      clickMenuOrButton(["delete", "confirm", "yes"]);
      removedCount += 1;
      showPill(`MovingOn: Deleted ${removedCount}/${titles.length}...`);
      await sleep(1400);
    }
  }

  showPill(
    removedCount > 0
      ? `✓ Unlisted ${removedCount} Facebook Marketplace post${removedCount > 1 ? "s" : ""}`
      : "MovingOn: No matching active Facebook posts found",
    true
  );
})();
