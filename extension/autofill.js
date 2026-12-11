(async function runMovingOnAutofill() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const response = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "GET_JOB_FOR_TAB" }, resolve);
  });
  const job = response?.job;
  if (!job) return;

  // Strict per-job guard so this script NEVER runs twice on the same listing
  if (window.__movingonActiveJobId === job.jobId) return;
  window.__movingonActiveJobId = job.jobId;

  const progressPrefix =
    job.batchTotal > 1 ? `[${job.batchIndex}/${job.batchTotal}] ` : "";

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

  // Lock scrollbars & disable CSS transitions on Facebook's Create Listing page to stop preview shaking
  if (window.location.hostname.includes("facebook.com")) {
    let styleEl = document.getElementById("movingon-no-shake-style");
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "movingon-no-shake-style";
      styleEl.textContent = `
        html, body {
          overflow-y: scroll !important;
          scrollbar-gutter: stable !important;
        }
        *, *::before, *::after {
          transition: none !important;
          animation: none !important;
          scroll-behavior: auto !important;
        }
        div[aria-label*="Preview" i], div[role="main"] {
          overflow-anchor: none !important;
          contain: layout style !important;
        }
      `;
      document.head.appendChild(styleEl);
    }
  }

  function setNativeValue(el, value) {
    if (!el || el.value === value) return true;
    const proto =
      el.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) {
      setter.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function findInputByLabels(keywords) {
    const candidates = Array.from(
      document.querySelectorAll(
        'input[type="text"], input:not([type]), input[type="number"], textarea'
      )
    );
    for (const el of candidates) {
      if (el.offsetParent === null) continue;
      const aria = (el.getAttribute("aria-label") || "").toLowerCase();
      const placeholder = (el.getAttribute("placeholder") || "").toLowerCase();
      const name = (el.getAttribute("name") || "").toLowerCase();
      const labelText = (
        el.closest("label")?.textContent ||
        document.querySelector(`label[for="${el.id}"]`)?.textContent ||
        ""
      ).toLowerCase();
      const combined = `${aria} ${placeholder} ${name} ${labelText}`;
      if (keywords.some((k) => combined.includes(k))) {
        return el;
      }
    }
    return null;
  }

  function findEnabledButtonByText(exactTargets) {
    const buttons = Array.from(
      document.querySelectorAll('div[role="button"], button')
    );
    for (const target of exactTargets) {
      const lower = target.toLowerCase();
      for (const btn of buttons) {
        if (btn.offsetParent === null) continue;
        if (btn.getAttribute("aria-disabled") === "true" || btn.disabled) continue;
        const txt = (btn.textContent || "").trim().toLowerCase();
        const aria = (btn.getAttribute("aria-label") || "").trim().toLowerCase();
        if (txt === lower || aria === lower) {
          return btn;
        }
      }
    }
    return null;
  }

  async function waitForAndClick(exactTargets, maxWaitMs = 10000) {
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
      const btn = findEnabledButtonByText(exactTargets);
      if (btn) {
        btn.click();
        return true;
      }
      await sleep(150);
    }
    return false;
  }

  function normalizeDropdownText(str) {
    return (str || "")
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function clickReactElement(el) {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const clientX = Math.round(rect.left + rect.width / 2);
    const clientY = Math.round(rect.top + rect.height / 2);
    const pointerOpts = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX,
      clientY,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      buttons: 1,
    };
    const mouseOpts = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX,
      clientY,
      button: 0,
      buttons: 1,
    };
    if (typeof el.focus === "function") el.focus();
    el.dispatchEvent(new PointerEvent("pointerdown", pointerOpts));
    el.dispatchEvent(new MouseEvent("mousedown", mouseOpts));
    el.dispatchEvent(new PointerEvent("pointerup", { ...pointerOpts, buttons: 0 }));
    el.dispatchEvent(new MouseEvent("mouseup", { ...mouseOpts, buttons: 0 }));
    el.dispatchEvent(new MouseEvent("click", { ...mouseOpts, buttons: 0 }));
  }

  function isElementVisible(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function findVisibleOptionByExactText(targets) {
    // 1. Check standard ARIA option/menu roles first
    const roleEls = Array.from(
      document.querySelectorAll(
        '[role="option"], [role="menuitem"], [role="menuitemradio"], [role="radio"]'
      )
    ).filter(isElementVisible);

    for (const target of targets) {
      const exact = roleEls.find((el) => normalizeDropdownText(el.textContent) === target);
      if (exact) return exact;
    }

    // 2. Fallback: scan all visible elements for exact option text (handles FB portals without role="option")
    const allEls = Array.from(
      document.querySelectorAll('div, span, li, a, button')
    ).filter((el) => {
      if (!isElementVisible(el)) return false;
      if (el.closest('textarea, input, [contenteditable="true"]')) return false;
      return true;
    });

    for (const target of targets) {
      const matches = allEls.filter((el) => normalizeDropdownText(el.textContent) === target);
      if (matches.length > 0) {
        // Pick the deepest/most specific visible element, then climb to its clickable row if present
        const leaf = matches[matches.length - 1];
        const clickable =
          leaf.closest(
            '[role="option"], [role="menuitem"], [role="menuitemradio"], [role="radio"], [role="button"], [tabindex="0"], [tabindex="-1"]'
          ) || leaf;
        return clickable;
      }
    }
    return null;
  }

  async function selectDropdownOption(triggerKeywords, optionKeywords, maxRetries = 4) {
    const findTrigger = () => {
      const triggers = Array.from(
        document.querySelectorAll('label[role="combobox"], div[role="combobox"], label')
      );
      return triggers.find((el) => {
        if (!isElementVisible(el)) return false;
        const txt = normalizeDropdownText(
          `${el.textContent || ""} ${el.getAttribute("aria-label") || ""}`
        );
        return triggerKeywords.some((k) => txt.includes(k.toLowerCase()));
      });
    };

    const normalizedTargets = optionKeywords.map(normalizeDropdownText).filter(Boolean);

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const trigger = findTrigger();
      if (!trigger) return false;

      // If already selected, we're done
      const currentText = normalizeDropdownText(trigger.textContent || "");
      if (normalizedTargets.some((t) => currentText.includes(t))) {
        return true;
      }

      // Click trigger to open dropdown if no target option is currently visible
      let matchedEl = findVisibleOptionByExactText(normalizedTargets);
      if (!matchedEl) {
        trigger.scrollIntoView({ block: "center" });
        await sleep(100);
        clickReactElement(trigger);

        // Poll up to 1.8s for Facebook's dropdown portal options to render
        const pollStart = Date.now();
        while (Date.now() - pollStart < 1800 && !matchedEl) {
          await sleep(120);
          matchedEl = findVisibleOptionByExactText(normalizedTargets);
        }
      }

      if (matchedEl) {
        // Primary: invoke Facebook's React onClick/onPress + DOM click in MAIN world
        await new Promise((resolve) => {
          try {
            chrome.runtime.sendMessage(
              { type: "SELECT_FB_DROPDOWN_OPTION", targets: normalizedTargets },
              resolve
            );
          } catch {
            resolve(null);
          }
        });
        await sleep(400);
        const afterMain = normalizeDropdownText(findTrigger()?.textContent || "");
        if (normalizedTargets.some((t) => afterMain.includes(t))) {
          return true;
        }

        // Secondary: isolated-world click fallback
        clickReactElement(matchedEl);
        await sleep(350);
        const updatedText = normalizeDropdownText(findTrigger()?.textContent || "");
        if (normalizedTargets.some((t) => updatedText.includes(t))) {
          return true;
        }
        matchedEl.click();
        const innerSpan = matchedEl.querySelector("span");
        if (innerSpan) clickReactElement(innerSpan);
        await sleep(350);
        const updatedText2 = normalizeDropdownText(findTrigger()?.textContent || "");
        if (normalizedTargets.some((t) => updatedText2.includes(t))) {
          return true;
        }
      }

      // Keyboard fallback: ArrowDown through options + Enter
      const kbTrigger = findTrigger();
      if (kbTrigger) {
        kbTrigger.focus();
        // Option order on FB Condition: New (1), Used - Like New (2), Used - Good (3), Used - Fair (4)
        const steps = normalizedTargets[0]?.includes("like new")
          ? 2
          : normalizedTargets[0]?.includes("fair")
            ? 4
            : 3;
        for (let s = 0; s < steps; s++) {
          kbTrigger.dispatchEvent(
            new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", keyCode: 40, bubbles: true })
          );
          await sleep(80);
        }
        kbTrigger.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true })
        );
        await sleep(350);
        const afterKb = normalizeDropdownText(findTrigger()?.textContent || "");
        if (normalizedTargets.some((t) => afterKb.includes(t))) {
          return true;
        }
      }

      await sleep(250);
    }
    return false;
  }

  async function attachStudioPhoto(dataUrl) {
    if (!dataUrl || !dataUrl.startsWith("data:image")) return false;
    const fileInput = document.querySelector('input[type="file"]');
    if (!fileInput) return false;
    try {
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const file = new File([blob], "movingon-studio.png", {
        type: blob.type || "image/png",
      });
      const dt = new DataTransfer();
      dt.items.add(file);
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      fileInput.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    } catch {
      return false;
    }
  }

  // STEP 1: Fast-fill photo, title, price, category, condition, description
  showPill(`${progressPrefix}Publishing "${job.title}"...`);
  await sleep(300);

  let filledTitle = false;
  let filledPrice = false;
  let filledDesc = false;
  let attachedPhoto = false;
  let reportedStarted = false;

  for (let attempt = 0; attempt < 50; attempt++) {
    if (!attachedPhoto && job.imageUrl) {
      attachedPhoto = await attachStudioPhoto(job.imageUrl);
    }
    if (!filledTitle) {
      const titleEl = findInputByLabels([
        "title",
        "what are you selling",
        "listing name",
        "posting title",
      ]);
      if (titleEl) {
        filledTitle = setNativeValue(titleEl, job.title || "");
        if (!reportedStarted) {
          reportedStarted = true;
          chrome.runtime.sendMessage({ type: "JOB_STARTED", jobId: job.jobId });
        }
      }
    }
    if (!filledPrice) {
      const priceEl = findInputByLabels(["price", "amount"]);
      if (priceEl) filledPrice = setNativeValue(priceEl, String(job.price ?? 0));
    }
    if (!filledDesc) {
      const descEl =
        findInputByLabels(["description", "details", "posting body", "describe"]) ||
        document.querySelector("textarea");
      if (descEl) filledDesc = setNativeValue(descEl, job.description || "");
    }
    if (filledTitle && filledPrice && filledDesc && (attachedPhoto || !job.imageUrl)) {
      break;
    }
    await sleep(250);
  }

  const isFacebook = window.location.hostname.includes("facebook.com");
  if (!isFacebook) {
    const host = window.location.hostname.toLowerCase();
    const MARKETPLACE_ADAPTERS = [
      { match: "craigslist.org", next: ["continue", "next"], submit: ["publish", "done with images", "continue"] },
      { match: "offerup.com", next: ["next", "continue"], submit: ["post", "publish", "list item"] },
      { match: "mercari.com", next: ["next", "continue"], submit: ["list", "list item", "publish"] },
      { match: "poshmark.com", next: ["next", "continue"], submit: ["list this item", "list item", "publish"] },
      { match: "nextdoor.com", next: ["next", "continue"], submit: ["post", "publish"] },
      { match: "ebay.com", next: ["continue", "next"], submit: ["list it", "list item", "submit"] },
    ];
    const adapter = MARKETPLACE_ADAPTERS.find((a) => host.includes(a.match)) || {
      next: ["next", "continue", "save and continue"],
      submit: ["publish", "post", "list item", "list it", "submit"],
    };

    await sleep(300);
    await waitForAndClick(adapter.next, 2500);
    await sleep(600);
    const published = await waitForAndClick(adapter.submit, 3500);
    await sleep(1200);
    showPill(
      published
        ? `${progressPrefix}✓ Published "${job.title}"`
        : `${progressPrefix}✓ Filled "${job.title}" (review & submit)`,
      true
    );
    chrome.runtime.sendMessage({ type: "JOB_PUBLISHED", jobId: job.jobId });
    return;
  }

  // Select Category & Condition dropdowns on Step 1
  const catKeywords = [
    job.category || "",
    "electronics & computers",
    "mobile phones",
    "furniture",
    "home goods",
    "household",
    "miscellaneous",
  ].filter(Boolean);
  let categorySelected = await selectDropdownOption(["category"], catKeywords);

  // Fallback: if Category dropdown didn't match, click Facebook's first suggested category pill
  if (!categorySelected) {
    const catLabel = Array.from(document.querySelectorAll('label[role="combobox"], div[role="combobox"], label'))
      .find((el) => isElementVisible(el) && normalizeDropdownText(el.textContent).includes("category"));
    if (catLabel) {
      const container = catLabel.parentElement?.parentElement || catLabel.parentElement;
      const pills = container
        ? Array.from(container.querySelectorAll('div[role="button"], button, span[role="button"]')).filter(
            (el) => isElementVisible(el) && !normalizeDropdownText(el.textContent).includes("category")
          )
        : [];
      if (pills.length > 0) {
        clickReactElement(pills[0]);
        await sleep(300);
        categorySelected = true;
      }
    }
  }

  // Condition should always be one of: Used - Like New, Used - Good, or Used - Fair
  const condKey = (job.condition || "").toLowerCase().trim().replace(/[\s-]+/g, "_");
  const condMap = {
    new: ["used - like new", "used - good", "used - fair"],
    like_new: ["used - like new", "used - good", "used - fair"],
    used_like_new: ["used - like new", "used - good", "used - fair"],
    good: ["used - good", "used - like new", "used - fair"],
    used_good: ["used - good", "used - like new", "used - fair"],
    fair: ["used - fair", "used - good", "used - like new"],
    used_fair: ["used - fair", "used - good", "used - like new"],
    poor: ["used - fair", "used - good", "used - like new"],
  };
  await selectDropdownOption(
    ["condition"],
    condMap[condKey] || ["used - good", "used - like new", "used - fair"]
  );
  await sleep(300);

  // Ensure Category & Condition are both selected (retry once if either is still unset)
  for (let pass = 0; pass < 2; pass++) {
    const catTrigger = Array.from(
      document.querySelectorAll('label[role="combobox"], div[role="combobox"], label')
    ).find((el) => isElementVisible(el) && normalizeDropdownText(el.textContent).includes("category"));
    if (catTrigger && normalizeDropdownText(catTrigger.textContent) === "category") {
      await selectDropdownOption(["category"], catKeywords);
    }

    const condTrigger = Array.from(
      document.querySelectorAll('label[role="combobox"], div[role="combobox"], label')
    ).find((el) => isElementVisible(el) && normalizeDropdownText(el.textContent).includes("condition"));
    if (condTrigger && normalizeDropdownText(condTrigger.textContent) === "condition") {
      await selectDropdownOption(
        ["condition"],
        condMap[condKey] || ["used - good", "used - like new", "used - fair"]
      );
    }
    await sleep(300);
  }

  // STEP 1 -> STEP 2: Click Next immediately once enabled
  const nextBtn = findEnabledButtonByText(["next"]);
  if (nextBtn) nextBtn.scrollIntoView({ block: "center" });
  await waitForAndClick(["next"], 10000);
  await sleep(700);

  // STEP 2: Check "Door pickup" if present
  const pickupCandidates = Array.from(
    document.querySelectorAll('input[type="checkbox"], div[role="checkbox"], label, span')
  );
  const doorPickupEl = pickupCandidates.find((el) => {
    if (el.offsetParent === null) return false;
    const txt = (el.textContent || el.getAttribute("aria-label") || "").toLowerCase();
    return txt.includes("door pickup") || txt.includes("door pick-up");
  });
  if (doorPickupEl) {
    const isChecked =
      doorPickupEl.checked ||
      doorPickupEl.getAttribute("aria-checked") === "true";
    if (!isChecked) {
      doorPickupEl.click();
      await sleep(200);
    }
  }

  // STEP 2 -> STEP 3: Click Publish ONCE (never double-click while FB is uploading photo, or FB creates duplicate listings!)
  let clickedPublish = false;
  const alreadyPublish = findEnabledButtonByText(["publish"]);
  if (alreadyPublish) {
    alreadyPublish.scrollIntoView({ block: "center" });
    alreadyPublish.click();
    clickedPublish = true;
  } else {
    const clickedNext2 = await waitForAndClick(["next"], 6000);
    if (clickedNext2) {
      await sleep(750);
    }
    clickedPublish = await waitForAndClick(["publish"], 12000);
  }

  // Wait up to 12s for Facebook's publish mutation to complete and leave /marketplace/create
  const publishStart = Date.now();
  while (
    Date.now() - publishStart < 12000 &&
    window.location.pathname.includes("/marketplace/create")
  ) {
    await sleep(350);
  }

  // Only retry Publish if we NEVER clicked Publish yet (never double-click an in-flight publish!)
  if (!clickedPublish && window.location.pathname.includes("/marketplace/create")) {
    const retryPub = findEnabledButtonByText(["publish"]);
    if (retryPub) {
      retryPub.scrollIntoView({ block: "center" });
      retryPub.click();
      clickedPublish = true;
      const retryStart = Date.now();
      while (
        Date.now() - retryStart < 8000 &&
        window.location.pathname.includes("/marketplace/create")
      ) {
        await sleep(350);
      }
    }
  }

  await sleep(600);
  const stillOnCreate = window.location.pathname.includes("/marketplace/create");
  showPill(
    stillOnCreate
      ? `${progressPrefix}⚠ Continuing to next listing...`
      : job.batchIndex < job.batchTotal
        ? `${progressPrefix}✓ Published! Next...`
        : `${progressPrefix}✓ All ${job.batchTotal} published!`,
    !stillOnCreate
  );
  // Always notify background once so the batch loop continues until every selected item is processed
  if (!window.__movingonSentDoneForJob) {
    window.__movingonSentDoneForJob = job.jobId;
    chrome.runtime.sendMessage({ type: "JOB_PUBLISHED", jobId: job.jobId, ok: !stillOnCreate });
  }
})();
