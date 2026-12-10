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
    const opts = { bubbles: true, cancelable: true, view: window };
    el.dispatchEvent(new PointerEvent("pointerdown", opts));
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    el.dispatchEvent(new PointerEvent("pointerup", opts));
    el.dispatchEvent(new MouseEvent("mouseup", opts));
    el.click();
  }

  async function selectDropdownOption(triggerKeywords, optionKeywords, maxRetries = 3) {
    const findTrigger = () => {
      const triggers = Array.from(
        document.querySelectorAll('label[role="combobox"], div[role="combobox"], label')
      );
      return triggers.find((el) => {
        if (el.offsetParent === null) return false;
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

      // Open dropdown if menu/listbox isn't already visible
      const hasOpenMenu =
        document.querySelectorAll(
          '[role="listbox"] [role="option"], [role="menu"] [role="menuitem"], [role="menu"] [role="menuitemradio"], div[role="option"]'
        ).length > 0;
      if (!hasOpenMenu) {
        trigger.scrollIntoView({ block: "center" });
        clickReactElement(trigger);
      }

      // Poll up to 1.5s for Facebook's dropdown portal options to render
      let matchedEl = null;
      const pollStart = Date.now();
      while (Date.now() - pollStart < 1500 && !matchedEl) {
        await sleep(150);
        const menuOptions = Array.from(
          document.querySelectorAll(
            '[role="listbox"] [role="option"], [role="menu"] [role="menuitem"], [role="menu"] [role="menuitemradio"], div[role="option"], div[role="menuitem"], div[role="menuitemradio"]'
          )
        ).filter((el) => el.offsetParent !== null);

        // Pass 1: exact match on option text
        for (const target of normalizedTargets) {
          matchedEl = menuOptions.find(
            (el) => normalizeDropdownText(el.textContent) === target
          );
          if (matchedEl) break;
        }
        // Pass 2: contains match on option text (only within actual menu/listbox options)
        if (!matchedEl) {
          for (const target of normalizedTargets) {
            if (target.length <= 3) continue;
            matchedEl = menuOptions.find((el) =>
              normalizeDropdownText(el.textContent).includes(target)
            );
            if (matchedEl) break;
          }
        }
      }

      if (matchedEl) {
        clickReactElement(matchedEl);
        await sleep(350);
        // Verify selection took effect (either menu closed or trigger text reflects a target)
        const updatedTrigger = findTrigger();
        const updatedText = normalizeDropdownText(updatedTrigger?.textContent || "");
        const stillOpen =
          document.querySelectorAll(
            '[role="listbox"] [role="option"], [role="menu"] [role="menuitemradio"], div[role="option"]'
          ).length > 0;
        if (!stillOpen || normalizedTargets.some((t) => updatedText.includes(t))) {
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

  for (let attempt = 0; attempt < 25; attempt++) {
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
      if (titleEl) filledTitle = setNativeValue(titleEl, job.title || "");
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
    await sleep(180);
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
    "furniture",
    "electronics",
    "household",
    "home goods",
    "miscellaneous",
  ].filter(Boolean);
  await selectDropdownOption(["category"], catKeywords);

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

  // STEP 1 -> STEP 2: Click Next immediately once enabled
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

  // STEP 2 -> STEP 3: Click Publish immediately (or Next -> Publish)
  let clickedPublish = false;
  const alreadyPublish = findEnabledButtonByText(["publish"]);
  if (alreadyPublish) {
    alreadyPublish.click();
    clickedPublish = true;
  } else {
    const clickedNext2 = await waitForAndClick(["next"], 6000);
    if (clickedNext2) {
      await sleep(750);
    }
    clickedPublish = await waitForAndClick(["publish"], 12000);
  }

  if (!clickedPublish) {
    showPill(`${progressPrefix}⚠ Review & click Publish`, false);
    return;
  }

  // Wait for Facebook's publish mutation to complete (URL leaves /create or up to 5s)
  const publishStart = Date.now();
  while (
    Date.now() - publishStart < 5000 &&
    window.location.pathname.includes("/marketplace/create")
  ) {
    await sleep(300);
  }
  await sleep(600);
  showPill(
    job.batchIndex < job.batchTotal
      ? `${progressPrefix}✓ Published! Next...`
      : `${progressPrefix}✓ All ${job.batchTotal} published!`,
    true
  );
  chrome.runtime.sendMessage({ type: "JOB_PUBLISHED", jobId: job.jobId });
})();
