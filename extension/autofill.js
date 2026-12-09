(async function runMovingOnAutofill() {
  if (window.__movingonAutofillRunning) return;
  window.__movingonAutofillRunning = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const response = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "GET_JOB_FOR_TAB" }, resolve);
  });
  const job = response?.job;
  if (!job) return;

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
        background: isDone ? "#111111" : "rgba(255,255,255,0.96)",
        color: isDone ? "#ffffff" : "#111111",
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

  function setNativeValue(el, value) {
    if (!el) return false;
    const proto =
      el.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    el.focus();
    if (setter) {
      setter.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.blur();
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

  function clickButtonByText(exactOrIncludesList) {
    const buttons = Array.from(
      document.querySelectorAll('div[role="button"], button, span[role="button"]')
    );
    for (const target of exactOrIncludesList) {
      const lower = target.toLowerCase();
      for (const btn of buttons) {
        if (btn.offsetParent === null) continue;
        if (btn.getAttribute("aria-disabled") === "true" || btn.disabled) continue;
        const txt = (btn.textContent || "").trim().toLowerCase();
        const aria = (btn.getAttribute("aria-label") || "").trim().toLowerCase();
        if (txt === lower || aria === lower) {
          btn.click();
          return true;
        }
      }
    }
    return false;
  }

  async function selectDropdownOption(triggerKeywords, optionKeywords) {
    const triggers = Array.from(
      document.querySelectorAll(
        'label[role="combobox"], div[role="combobox"], div[role="button"], label'
      )
    );
    const trigger = triggers.find((el) => {
      if (el.offsetParent === null) return false;
      const txt = `${el.textContent || ""} ${el.getAttribute("aria-label") || ""}`.toLowerCase();
      return triggerKeywords.some((k) => txt.includes(k));
    });
    if (!trigger) return false;
    trigger.click();
    await sleep(600);

    const options = Array.from(
      document.querySelectorAll('div[role="option"], div[role="menuitem"], span')
    );
    for (const kw of optionKeywords) {
      const lower = kw.toLowerCase();
      const match = options.find((el) => {
        if (el.offsetParent === null) return false;
        const txt = (el.textContent || "").trim().toLowerCase();
        return txt === lower || txt.includes(lower);
      });
      if (match) {
        match.click();
        await sleep(350);
        return true;
      }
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

  // STEP 1: Fill photo, title, price, category, condition, description
  showPill(`${progressPrefix}Step 1/3: Filling "${job.title}"...`);

  let filledTitle = false;
  let filledPrice = false;
  let filledDesc = false;
  let attachedPhoto = false;

  for (let attempt = 0; attempt < 16; attempt++) {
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
    await sleep(450);
  }

  const isFacebook = window.location.hostname.includes("facebook.com");
  if (!isFacebook) {
    showPill(`${progressPrefix}✓ Filled "${job.title}" — Click Publish`, true);
    chrome.runtime.sendMessage({ type: "JOB_PUBLISHED" });
    return;
  }

  // Facebook Marketplace: select Category & Condition dropdowns
  const catKeywords = [
    job.category || "",
    "furniture",
    "electronics",
    "household",
    "home goods",
    "miscellaneous",
  ].filter(Boolean);
  await selectDropdownOption(["category"], catKeywords);

  const condMap = {
    new: ["new"],
    like_new: ["used - like new", "like new"],
    good: ["used - good", "good"],
    fair: ["used - fair", "fair"],
    poor: ["used - fair", "fair"],
  };
  const condOptions = condMap[job.condition] || ["used - good", "good"];
  await selectDropdownOption(["condition"], condOptions);

  await sleep(900);

  // Advance Step 1 -> Step 2 (Click Next)
  showPill(`${progressPrefix}Step 2/3: Setting Door pickup...`);
  for (let i = 0; i < 8; i++) {
    if (clickButtonByText(["next"])) break;
    await sleep(600);
  }
  await sleep(1600);

  // STEP 2: Select "Door pickup" if present, then click Next (or Publish if 2-step)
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
      await sleep(500);
    }
  }

  // Click Next to reach Step 3 (or Publish if Facebook is already on final step)
  showPill(`${progressPrefix}Step 3/3: Publishing listing...`);
  if (!clickButtonByText(["publish"])) {
    clickButtonByText(["next"]);
    await sleep(1600);
    // STEP 3: Click Publish
    for (let i = 0; i < 10; i++) {
      if (clickButtonByText(["publish"])) break;
      await sleep(600);
    }
  }

  await sleep(2200);
  showPill(
    job.batchIndex < job.batchTotal
      ? `${progressPrefix}✓ Published! Opening next listing...`
      : `${progressPrefix}✓ All listings published!`,
    true
  );
  chrome.runtime.sendMessage({ type: "JOB_PUBLISHED" });
})();
