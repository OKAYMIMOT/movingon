---
type: Chronological Log
title: MovingOn Session & Architecture Log
description: Reverse-chronological log of milestones, migrations, and pull requests.
---

# MovingOn Log

## 2026-12-20 - Custom Domain Migration (`www.movingon.online`) & Render Alembic Fix
* **Accomplished**:
  * Migrated production domain references from `www.movingonpantry.com` to `https://www.movingon.online` (with `movingon.online` 308 permanent redirect) across `app/config.py` (`app_web_url` for Stripe Checkout), `app/main.py` & `render.yaml` (`CORS_ORIGINS`, `APP_WEB_URL`), Chrome extension `v1.0.9` (`extension/manifest.json`, `extension/background.js`, `extension/popup.js`), and `README.md`.
  * Fixed Render startup migration failure by shortening Alembic revision `0017` ID from `0017_generous_free_starter_credits` (34 chars, exceeding PostgreSQL `alembic_version.version_num` `VARCHAR(32)` limit) to `0017_starter_credits_300` (24 chars) in `migrations/versions/0017_generous_free_starter_credits.py`.
  * Synced Chrome extension `v1.0.9` to `C:\Users\miles\Downloads\MovingOn-Auto-Poster`.
* **Commits**: `6e2ddab`, `7d55dbe` (pushed to `main`, live on Vercel + Render).
* **Verified**: `28 passed` (`pytest tests -q`), `next build` succeeded (`16/16` routes), `https://movingon.online` returned `308` → `https://www.movingon.online/`, `https://www.movingon.online` returned `200 OK`, and `https://movingon-api.onrender.com/health/live` returned `200 OK` with `access-control-allow-origin: https://www.movingon.online`.

## 2026-12-18 (Evening) - Custom Domain (`www.movingonpantry.com`) Production Wiring
* **Accomplished**:
  * Configured `https://www.movingonpantry.com` (with `movingonpantry.com` 308 redirect) across backend `app/config.py` (`app_web_url` for Stripe Checkout), `app/main.py` & `render.yaml` (`CORS_ORIGINS`), Chrome extension `v1.0.8` (`extension/manifest.json`, `extension/background.js`, `extension/popup.js`), and `README.md`.
* **Commit**: `2f4cad0` (pushed to `main`, live on Vercel + Render).
* **Verified**: `28 passed` (`pytest tests -q`), `next build` succeeded (`16/16` routes), `https://www.movingonpantry.com` returned `HTTP/1.1 200 OK`.

## 2026-12-18 - AI Seller Always-On Reliability, Natural Marketplace Replies & Outgoing Bubble Detection
* **Accomplished**:
  * **Always-On Auth Fallback (`web/lib/requireAuth.ts`)**: Added a 4-second timeout on `/auth/me` plus local unexpired-JWT validation fallback whenever Render (`movingon-api.onrender.com`) returns `5xx` (e.g., `502 Bad Gateway` / `no-deploy`) or is unreachable, so `POST /api/marketplace-reply` on Vercel never stalls.
  * **Marketplace Inbox Matching & Title Fallback (`extension/messenger_responder.js`)**: Relaxed `findMatchingListing()` to handle truncated Facebook titles (`>= 40%` word overlap or 2+ leading words), allowed opening any unread/waiting row on `/marketplace/inbox`, and added `extractListingTitleFromChat()` so open Marketplace buyer threads are never silently skipped if `localStorage` listings are stale.
  * **Natural, Human Marketplace Replies (`web/app/api/marketplace-reply/route.ts`)**: Filtered out past pickup dates, stopped dumping every date/time on initial `"Is this still available?"` inquiries (replies simply and asks when they'd like to pick up), and capped scheduling replies to 2–3 concise upcoming dates/windows only when the buyer asks.
  * **Outgoing Seller Bubble Detection (`extension/messenger_responder.js`)**: Upgraded `hasSellerBubbleColor()` to detect CSS `gradient(` backgrounds (Facebook's purple/blue outgoing bubbles), `flex-end`/`row-reverse` containers, `"You sent"` row headings, and multi-line right-aligned bubbles in narrow popups so the AI seller never replies to the user's own messages.
  * **Extension Sync**: Synced updated extension to `C:\Users\miles\Downloads\MovingOn-Auto-Poster`.
* **Commits**: `2468330`, `fe6cc97`, `009084d`, `59929a8` (pushed to `main`, deployed on Vercel).
* **Verified**: `npm run build` in `web/` passed cleanly (0 errors).

## 2026-12-14 - Live AI Seller Auth, Marketplace Inbox Unread Loop, MovingOn-Only Filter & Pickup Town Extraction
* **Accomplished**:
  * **AI Seller Auth & Automatic Listing Context Sync (`extension/background.js`, `extension/bridge.js`, `extension/manifest.json`)**:
    * Fixed `401` / `API error` on `/api/marketplace-reply` after the `8acb730` security lockdown by syncing `movingon_auth_token` from MovingOn tabs and attaching `Authorization: Bearer <token>` with automatic token refresh on `401`.
    * Added continuous auto-sync in `bridge.js` (`DOMContentLoaded`, `load`, `visibilitychange`, and 3s fingerprint poll) plus `PULL_AI_SELLER_CONTEXT` in `background.js` (reads `movingon_published_listings`, `movingon_polished_listings`, and sellable `movingon_saved_items` from any open MovingOn tab, falling back to `GET /properties/{id}/listings` on `https://movingon-api.onrender.com`).
    * Synced extension updates (`v1.0.6`) to `C:\Users\miles\Downloads\MovingOn-Auto-Poster` via `scripts/sync_extension.bat`.
  * **Facebook Marketplace Inbox Automated Unread Loop (`extension/messenger_responder.js`)**:
    * Rebuilt `/marketplace/inbox` scanning using direct blue-unread-dot detection + `TreeWalker` text matching (`"waiting for your response"`, `"sent you a message"`, `·`), real coordinate `PointerEvent` + `MouseEvent` clicks via `document.elementFromPoint(x, y)`, and reliable floating chat popup closing (`Close chat` button + `Escape` fallback).
    * Fixed `executeReplyNow()` aborting on `/marketplace/inbox` (`getActiveThreadKey` vs `window.location.pathname`), handled Facebook's `"Send a quick response"` card pushing buyer messages above the popup viewport, and wired automatic post-reply close → open next unread buyer looping.
    * Enforced strict **MovingOn-only listing matching** (never opens or replies to personal chats or non-MovingOn Marketplace items) and removed the already-read fallback sweep so the AI seller sits idle watching once all unread MovingOn chats are answered.
  * **Pickup Town Extraction & Exact Date/Time Hydration (`web/app/api/marketplace-reply/route.ts`, `extension/background.js`)**:
    * Upgraded `generalArea` parsing to cleanly extract the town/city from any US address format (with or without apartment numbers, commas, state, or ZIP) and reply with the town when asked for pickup area while keeping the full street address private until the buyer commits to heading over.
    * Fixed AI Seller replying `"flexible upcoming dates"` by hydrating `selectedDates` and `dateTimes` from `GET /properties/{id}/portal-state` in `PULL_AI_SELLER_CONTEXT` and `GENERATE_AI_SELLER_REPLY`, preserving existing schedule context in `START_AUTO_POST_BATCH`, and preserving pickup time windows for 3+ dates in `/api/marketplace-reply` (removing the `"flexible upcoming dates"` fallback).
* **Commits**: `d4ca3bd`, `6d005ce`, `9543368` (pushed to `main`, deployed on Vercel).
* **Verified**: `node --check` on all extension scripts (0 errors), `npx tsc --noEmit` (0 errors), live Facebook Marketplace Inbox auto-opening, replying, and closing verified working.

## 2026-12-12 - Full Real-Time Cross-Device Sync, 30-Day Auth Sessions, AI Seller Address Rules & Mobile Cleanup
* **Accomplished**:
  * **Phone-to-Desktop Live Sync & 30-Day JWT Fix (`app/config.py`, `web/lib/api.ts`, `web/app/portal/page.tsx`)**:
    * Extended `jwt_expire_minutes` from `60` (1 hour) to `43200` (30 days) in `app/config.py` and prefixed `401` errors in `web/lib/api.ts` so expired sessions are immediately detected instead of silently failing cloud sync.
    * Added `ensurePropertyAndRoom()`, `movingon_active_room_id` caching, and `pushPendingItemToCloud()` with automatic retry and in-flight deduplication in the 2.5s sync loop + `focus`/`visibilitychange` listeners so phone camera scans always mirror live to desktop.
  * **Full Portal State Cross-Device Sync (`migrations/versions/0015_property_portal_state.py`, `app/models.py`, `app/routers/properties.py`, `web/lib/api.ts`, `web/app/portal/page.tsx`)**:
    * Added `portal_state` (`Text`) column on `properties` (Alembic migration `0015_property_portal_state`) and `GET`/`PUT /properties/{property_id}/portal-state` endpoints with **server-assigned monotonic versioning** (`prev_version + 1`) to eliminate device clock skew.
    * Synced calendar availability dates (`selectedDates`), time window dropdowns (`dateHourRanges` & `dateTimes`), published listings, AI-polished listing copy (`polishedListings`), connected marketplaces, auto-donate days, and seller phone live every 2.5s across devices.
    * Wired debounced (`350ms`) `updateInventoryItem` persistence into `handleUpdateItemName` and `handleUpdateItemPrice` (with in-progress local edit protection) so item titles and prices sync live between phone and desktop.
  * **AI Seller Address & Pickup Phrasing (`web/app/api/marketplace-reply/route.ts`)**:
    * Updated AI Seller to share only the town (`generalArea`) before a buyer is serious/committed, and share the full pickup address once the buyer is committed and asks for the meet-up location/address or says they are ready to head over.
    * Updated pickup confirmation phrasing to `"Sounds good, let me know when you are ready to head over and I will send the address."`
  * **Mobile UI Cleanup (`web/app/portal/page.tsx`)**:
    * Hidden the **MovingOn Auto-Poster Chrome Extension** card on mobile viewports (`< 720px`) via `.mo-desktop-only` while keeping it visible on desktop.
  * **Live Unlist / Unlist All Cross-Device Sync (`web/app/portal/page.tsx`)**:
    * Made `remoteListings` from Postgres the source of truth in the 2.5s sync poller so clicking **Unlist** or **Unlist All Posts** on desktop immediately clears those listings and resets `ordersPlaced` on mobile.
  * **Camera Deduplication & Mobile Title Input Fixes (`web/app/portal/page.tsx`, `web/app/api/identify/route.ts`)**:
    * Tightened `findMatchingItemIndex` subset matching from `minLen >= 1` to `minLen >= 2` and visual crop diff threshold from `< 22` to `< 12` (plus clarified the `/api/identify` prompt) so distinct items in the same category (e.g., vintage studio lights vs. an existing lamp) register as new items instead of merging as a `"Better photo"`.
    * Added `onKeyDown` / `onKeyUp` spacebar propagation guards on the inline listing title `<input>` so pressing Space on mobile/desktop no longer toggles `<details>` (**View Listing**).
    * Removed the dead per-item **Post Listing** button on Page 3, leaving only **Post All Listings**.
  * **PRD Persona & Story (`docs/PRD_PERSONA.md`, `docs/PRD_PERSONA_STORY.md`)**:
    * Created the MovingOn PRD Persona (**Sarah Jenkins**) and end-to-end 3-act PRD Persona Story and uploaded both to the MovingOn NotebookLM notebook.
* **Commits**: `ca425ac`..`a4f69f6` (pushed to `main`, deployed on Vercel & Render).
* **Verified**: `npx tsc --noEmit` (0 errors), `pytest tests/test_auth.py tests/test_properties.py tests/test_inventory.py` (all passed), live phone-to-desktop sync verified working for photos, calendar dates, times, titles, and prices.

## 2026-12-11 - Live AI Seller Perfection, Full Batch Publishing Fix, Photo Retention & Page 3 Refresh Persistence
* **Accomplished**:
  * **AI Seller & Product Description Refinement (`web/app/api/marketplace-reply/route.ts`, `web/app/api/marketplace-listing/route.ts`, `app/services/listing_copy.py`)**:
    * Made AI seller replies and product descriptions shorter, more concise, and nonchalant; removed all estate-sale mentions across listing copy and seller replies.
    * Enforced clean sentence formatting/capitalization/punctuation, removed parentheses `()` around pickup times, and standardized pickup phrasing to `"It's available for pick up on <date> from <time>"`.
  * **Live Facebook Messenger & Mini Chat Popup AI Seller (`extension/messenger_responder.js`, `extension/background.js`, `extension/manifest.json`, `extension/popup.html`, `extension/popup.js`)**:
    * Expanded `manifest.json` matches for SPA navigation on `facebook.com/*` and `messenger.com/*`; added popup AI Seller toggle, live reply stats, and **Open Marketplace Inbox** button plus 1-minute `movingon_inbox_poll` alarm.
    * Replaced brittle container lookups with `findChatContainer(composer)` (walks up the DOM from the composer so both bottom-right mini chat popups and full-page Messenger work identically), added conversation history extraction, filtered out Meta scam notices and `· buyer` labels, and moved the status pill to bottom-left.
    * Fixed doubled text insertion (removed bubbling `ClipboardEvent("paste")` in favor of a single `document.execCommand("insertText")` with duplication guard), stopped self-reply loops (saturated blue/purple seller bubble detection + `movingon_sent_texts` tracking + 20s per-thread cooldown), added a 28–33s natural human reply delay, added `MAIN`-world `CLICK_MESSENGER_SEND` (invoking React `onClick`/`onPress` + pointer/mouse events + Enter fallback), and guarded `chrome.storage` against invalidated extension contexts on reload.
  * **Batch Auto-Posting & Unlist Reliability (`extension/background.js`)**:
    * Fixed a double-advance race condition in `startNextJob(expectedJobId)` where `tryInjectAutofill` (`/marketplace/you/selling` redirect) and `JOB_PUBLISHED` (`setTimeout`) both advanced the queue and skipped every other listing (2/4 → now 4/4 reliably).
    * Added `chrome.runtime.onInstalled` auto-reinjection of `bridge.js` into open MovingOn tabs so **Post All Listings** and **Unlist All Posts** never disconnect after an extension reload.
    * Synced all updated extension files to `C:\Users\miles\Downloads\MovingOn-Auto-Poster` and `C:\Users\miles\Desktop\MovingOn-Auto-Poster`.
  * **Photo Retention & Page 3 Refresh Persistence (`app/routers/listings.py`, `app/worker.py`, `app/routers/inventory.py`, `web/app/portal/page.tsx`)**:
    * Disabled automatic post-publish photo deletion in `app/routers/listings.py` and `app/worker.py`; photos now stay permanently saved in Postgres & S3/R2 until sold or explicitly deleted by the user on Page 3 (`delete_inventory_item` handles S3/R2 cleanup on delete).
    * Persisted auth token, active property, current step, scanned items (`movingon_saved_items`), item thumbnails (`movingon_item_images`), pickup dates/times, polished copy, published listings (`movingon_published_listings`), and unlisted item IDs (`movingon_unlisted_item_ids`) in `localStorage` so Page 3 stays logged in and displays all listed/unlisted items across refreshes.
    * Added **Post N New Listings** batch button and per-item **Post Listing** button for newly scanned items added after earlier items are already listed, and gated marking items published on `MOVINGON_POST_LISTINGS_ACK`.
* **Commits**: `4fbb9a0`..`4e44375` (pushed to `main`, deployed on Vercel & Render).
* **Verified**: `pytest tests/test_listings.py` (`1 passed`), `npx tsc --noEmit` (0 errors), `node --check` on extension scripts (0 errors), live end-to-end Facebook Marketplace publishing, unlisting, and AI Seller verified working.

## 2026-12-10 (Late) - Full End-to-End Post All / Unlist All, Live AI Seller Messenger Responder & Step 3 Polish
* **Accomplished**:
  * **Chrome Extension End-to-End Automation (`extension/manifest.json`, `extension/background.js`, `extension/autofill.js`, `extension/unlist.js`, `extension/bridge.js`, `extension/messenger_responder.js`, `extension/icons/*`)**:
    * Solved Facebook Marketplace `Condition` (`Used - Like New` / `Used - Good` / `Used - Fair`) and `Delete listing` confirmation clicks by invoking Facebook's React `__reactProps$` / `__reactFiber$` handlers in `world: "MAIN"`, plus category suggestion-pill fallback and full multi-step delete modal traversal (`Delete` → `Prefer not to answer` → `Confirm`).
    * Added `"unlimitedStorage"` and `"alarms"` permissions in `manifest.json`, persisted both `Post All` (`movingon_post_state`) and `Unlist All` (`movingon_unlist_state`) queues in `chrome.storage.local`, and used unique cache-busted job URLs (`?mo_job=...`, `?mo_unlist=...`) so MV3 worker sleep never drops items 4+.
    * Prevented duplicate listings during slow studio-photo uploads by clicking `Publish` strictly once with a 12s upload wait and `(platform, item_id)` deduplication.
    * Built continuous `unlistAll` mode (deletes every active Marketplace listing until zero remain), automatic post-publish/post-unlist return to the MovingOn tab (`returnToMovingOnTab`), and `safeSendMessage` guards in `bridge.js` against invalidated contexts.
    * Built live Facebook Messenger / Marketplace Inbox **AI Seller auto-responder** (`extension/messenger_responder.js` + `GENERATE_AI_SELLER_REPLY` in `background.js`) using `/api/marketplace-reply` and synced pickup schedules.
    * Matched extension PNG icons (`16/48/128px`) to the web app's sage-green favicon (`web/app/apple-icon.png`) and synced all extension updates to `Desktop\MovingOn-Auto-Poster` and `Downloads\MovingOn-Auto-Poster`.
  * **Portal Step 3 & AI Identification (`web/app/portal/page.tsx`, `web/app/api/identify/route.ts`, `app/services/vision.py`)**:
    * Fixed local junk removal `Book Pickup` to trigger native `tel:` phone call popups; aligned all 4 Reference List PDF buttons to identical 2-line layouts; fixed calendar pickup date/time initialization so `Post All Listings` enables immediately; upgraded calendar to disable past dates and navigate up to 3 months out; hid unnecessary `Next: Orders →` button on Step 3.
    * Added prominent **MovingOn Auto-Poster Chrome Extension** download card, single unified **Email & Text Pickup Alerts** permission banner (covering Marketplace, Junk Pickup, and Harborlight Donations), **Price & Title Check** disclosure for collectibles & high-ticket appliances, inline price editing on Page 3, individual item **Unlist** buttons, DB/UI clearing when items are unlisted, and renamed `"Harbor Light"` → `"Harborlight"`.
    * Locked Page 3 titles to preserve accurate Page 2 item names, ensured all sell items finish studio photo prep before posting, and upgraded `/api/identify` & `vision.py` to cross-reference visual/industrial brand signatures (e.g., Apple iPhone Pro, Coors Banquet, Roku) and avoid assuming phone cases.
* **Commits**: `e632031`..`5cc4afb` (pushed to `main`, deployed on Vercel & Render).

## 2026-12-10 - Quantity Stacking, Sticky Dispositions, Brand-Honest AI, Photo PDFs & Extension Handshake
* **Accomplished**:
  * **Backend `quantity` Persistence**: Added `quantity` (`Integer`, default `1`) to `InventoryItem` (`app/models.py`), created Alembic migration `0014_inventory_quantity.py`, and wired `quantity` through `app/routers/inventory.py` and `web/lib/api.ts`.
  * **Portal UX & Reliability (`web/app/portal/page.tsx`)**:
    * Fixed Page 2 `Sell` / `Keep` / `Donate` / `Junk` snap-back bug using sticky `localDispositionRef` until Postgres sync catches up.
    * Added inline editable product names on Page 3 (`handleUpdateItemName`), required pickup dates & time windows before `Post All Listings` is enabled, and replaced unverified junk hauler dates with `"Call or book to confirm availability"`.
    * Upgraded Reference Lists (`Keep`, `Sell`, `Donate`, `Junk Pickup`) with consistent stacked `PDF` buttons and photo-rich, print-ready PDF exports (`handleDownloadDispositionPdf`).
    * Added `Confirmed Pickups` card in Step 3 and required `MOVINGON_POST_LISTINGS_ACK` from the Chrome extension before marking items `✓ Listed`.
  * **AI Accuracy (`web/app/api/enhance-photo/route.ts`, `web/app/api/identify/route.ts`)**:
    * Enforced strict **Brand & Logo Honesty** in Studio AI photo recreation (never fabricate/guess logos; prefer unbranded over wrong brand).
    * Upgraded Camera AI identification for smarter brand/product recognition and cross-angle deduplication.
  * **Chrome Extension (`extension/autofill.js`, `extension/bridge.js`, `extension/manifest.json`)**:
    * Added per-marketplace autofill adapters (Craigslist, OfferUp, Mercari, Poshmark, Nextdoor, eBay), `BUYER_MESSAGE_SYNC` bridge forwarding, improved Facebook `Condition` dropdown selection + publish verification, and expanded `manifest.json` matches to `https://*.vercel.app/*` and `http://localhost:3000/*`.
* **Commits**: `2b1d9e8`, `f25218f` (pushed to `main`).
* **Verified**: `npx tsc --noEmit` (0 errors), `pytest tests/test_inventory.py tests/test_listings.py` (`2 passed`).

## 2026-12-09 - Rate Limiting, Donate Disposition & Pickup Notifications
* **Accomplished**:
  - **API Rate Limiting (`web/lib/rateLimit.ts`, `web/app/api/identify/route.ts`, `web/app/api/enhance-photo/route.ts`, `web/app/api/price-check/route.ts`)**: Added sliding-window IP rate limiter (`429` + `Retry-After` headers) protecting `/api/identify` (60/min), `/api/enhance-photo` (40/min), and `/api/price-check` (40/min).
  - **Page 2 `Donate` Disposition (`web/app/portal/page.tsx`)**: Added `"donate"` (`Donate`) alongside `Sell`, `Keep`, and `Junk` in the Step 2 disposition selector and Postgres sync poller.
  - **Email & SMS Pickup Notifications (`web/lib/notifications.ts`, `web/app/api/marketplace-reply/route.ts`, `web/app/portal/page.tsx`)**: Wired Resend Email + Twilio SMS alerts when `pickupConfirmed: true`, routed to the seller's account email/phone; added required phone number field to the Create Account form; configured `RESEND_API_KEY` and `TWILIO_*` env vars in Vercel and redeployed.
  - **README Sync (`README.md`)**: Updated `README.md` to reflect live Vercel + Render production deployment.
  - **Harbor Light Project Integration (`app/models.py`, `migrations/versions/0013_harbor_light_donations.py`, `app/routers/harbor_light.py`, `web/app/api/harbor-light/route.ts`, `web/app/portal/page.tsx`, `web/app/partners/page.tsx`)**: Added Step 3 *4. Donate to Harbor Light Project* card (pickup scheduling + Tax-Deductible Receipt PDF + Zero-Waste Estate Mode `Off/7d/14d`), `/partners` Donation Intake Queue, and permanent Render PostgreSQL persistence.
  - **Browser Tab Favicon & Apple Touch Icon (`web/app/icon.svg`, `web/app/apple-icon.png`)**: Added a custom sage-green (`#315c4b`) & warm-cream (`#f7f5f0`) home-and-path SVG favicon (`596ab22`) matching the start page palette, plus `apple-icon.png` (`d470298`).
* **Current State**: `main` (`596ab22`) is deployed to **Vercel** (`https://movingon-nine.vercel.app`) and **Render** (`https://movingon-api.onrender.com`).
* **Next Steps**:
  1. Enable 2FA on Vercel, Render, and GitHub accounts (and optionally set `HARBOR_LIGHT_EMAIL` in Vercel).

## 2026-12-08 - Late Session Wrap-up (Chrome Auto-Poster Extension, Live Phone↔Desktop Sync & Final Polish)
* **Accomplished**:
  - **MovingOn Auto-Poster Chrome Extension (`extension/` + synced to `C:\Users\miles\Downloads\MovingOn-Auto-Poster`)**: Built Manifest V3 extension with minimalist obsidian/alabaster `M` monogram icons (`icon16/48/128.png`), `document_start` DOM handshake, single-tab sequential 3-step Facebook Marketplace auto-publisher (photo upload, Title/Price/Category/Condition/Description, **Door pickup**, **Publish**, auto-return to MovingOn tab), scrollbar/transition CSS lock to stop Facebook preview shaking, and automated **Unlist All Posts** (`extension/unlist.js`).
  - **Live Cross-Device Phone ↔ Desktop Sync (`app/models.py`, `migrations/versions/0012_inventory_image_url_text.py`, `app/routers/inventory.py`, `web/lib/api.ts`, `web/app/portal/page.tsx`)**: Widened `inventory_items.image_url` to `Text`, saved `image_url` on `create_inventory_item`, added `DELETE /properties/{id}/items/{item_id}` + `ORDER BY id ASC`, added 720px JPEG compression (`compressForDbSync`) and a 2.5s live Postgres sync poller so adds, deletes, studio photos, prices, and Sell/Keep/Junk toggles mirror simultaneously across phone and desktop without reordering items.
  - **5-Minute Free-Plan Auto-Purge & UX Polish (`app/routers/listings.py`, `web/app/api/marketplace-listing/route.ts`, `web/app/portal/page.tsx`, `web/app/styles.css`, `extension/`)**: Added built-in 300s FastAPI daemon timer (`_purge_item_photo_after_publish`) so published photos purge on Render's Free Plan without Celery/Redis; removed bullet points from listing descriptions for natural human estate-sale copy; added numbered desktop step navigation (`1 Scan`, `2 Choose`, `3 Orders & Pickups`), `View Listing` button on Step 3, `Clear All` and live camera `Retake` on Step 2, browser Back step history, restored `Keep` default + automatic Step 2 Cloud Studio editing (with `notes="studio_done"` single-edit guard so studio photos are never re-edited), centered landing page copy above the fold (`100dvh`), and renamed the Chrome Extension cleanly to `MovingOn`.
  - **Local Cleanup**: Stopped all 7 local background tasks (Cloudflare Quick Tunnel, local Next.js server, and probe scripts) — app runs 100% in the cloud.
* **Current State**: `main` (`838cb94`) is live in production on **Vercel** (`https://movingon-nine.vercel.app`) and **Render** (`https://movingon-api.onrender.com`), with the Chrome Extension ready in `extension/` and `C:\Users\miles\Downloads\MovingOn-Auto-Poster`.
* **Next Steps**:
  1. Add lightweight rate-limiting on `/api/identify`, `/api/enhance-photo`, and `/api/price-check` before wide public launch.
  2. Enable 2FA on Vercel, Render, and GitHub accounts and rotate any keys previously pasted in chat.

## 2026-12-08 - Session Wrap-up (Production Launch on Vercel + Render, Cloud Studio AI & Live Market Pricing)
* **Accomplished**:
  - **Production Deployment (`https://movingon-nine.vercel.app` + `https://movingon-api.onrender.com`)**: Upgraded `next` to `^15.5.29` (`CVE-2025-66478`), deployed frontend (`web/`) to Vercel with `GEMINI_API_KEY`, `AI_PROVIDER=gemini`, and `NEXT_PUBLIC_API_URL`; configured `render.yaml` for Render's 100% Free Plan (FastAPI + PostgreSQL), fixed `Dockerfile` (`$PORT` + `alembic upgrade head`), normalized `postgres://` URLs in `app/db.py` & `migrations/env.py`, added `httpx` to production deps, and enabled `CORSMiddleware` in `app/main.py`.
  - **Fast Walkthrough Scanner & Smart Deduplication (`web/app/portal/page.tsx`, `web/app/api/identify/route.ts`)**: Built non-blocking walkthrough capture with 2–3x parallel AI workers, latest-first 4-frame ring buffer, `7s` abort timeout, 4-state frosted-white camera HUD, full-bleed `object-fit: cover` viewfinder, 22% no-cutoff crop padding, 10s time-window + brightness-normalized visual + semantic deduplication, and strict built-in fixture exclusion (cabinets, floors, ceiling fans, etc.).
  - **Cloud Gemini Studio AI & Live Google Search Pricing (`web/app/api/enhance-photo/route.ts`, `web/app/api/price-check/route.ts`)**: Replaced on-device WebAssembly cutouts with 3x parallel Cloud Gemini Studio AI (`gemini-2.5-flash-image`) for smooth 60fps Page 2 scrolling; added automatic live Google Search market appraisal (`/api/price-check`) pricing by exact brand, model, and condition (returning `verified_brand` only when 100% certain) + inline price editing + Page 2 `Retake` & instant `✕` delete.
  - **Auth, UX, Storage & AI Seller Polish (`app/storage.py`, `app/worker.py`, `web/app/api/marketplace-listing/route.ts`, `web/app/api/marketplace-reply/route.ts`)**: Added `Confirm password` on sign-up, removed Demo Mode button and Move-Out Deadline panel, forced exact top-of-page scroll (`y=0`) and `1.0` mobile viewport zoom, persisted connected marketplaces in `localStorage` (starting empty), added `Unlist All Posts`, added default local junk removal providers fallback, added automatic post-publish S3/R2 + client photo deletion, stripped street address from AI Seller prompt so it never leaks, required citing exact pickup time windows, and added casual estate-sale mentions to nonchalant listing descriptions.
* **Current State**: `main` (`e6f0fe3`) is live in production on Vercel (`https://movingon-nine.vercel.app`) and Render (`https://movingon-api.onrender.com`, `HTTP 200`).
* **Next Steps**:
  1. Add lightweight rate-limiting on `/api/identify`, `/api/enhance-photo`, and `/api/price-check` before wide public traffic.
  2. Configure S3/Cloudflare R2 credentials on Render when ready to persist temporary item photos server-side.
  3. Enable 2FA on Vercel, Render, and GitHub accounts and rotate any keys previously shared in chat.

## 2026-12-07 - Session Wrap-up (Mobile Studio Photos, Live Tracking & Marketplace Polish)
* **Accomplished**:
  - **1080p HD Camera, Fast Live Tracking & Auto-Upgrade (`web/app/portal/page.tsx`)**: Upgraded rear camera to `1920x1080` with `68vh` uncropped viewfinder (`object-fit: contain`), 2-frame `60ms` sharpness burst, fast `640px` AI preview (`1.1s` scan interval) while cropping from full-HD, fluid on-device **white** tracking box that snaps **green (`Scanned`)** for `0.9s` on confirmed capture, bigger `88×88` Page 2 thumbnails, and automatic photo replacement when a sharper/better-framed angle of an already-scanned item is detected.
  - **On-Device AI Subject Separation & Contrasting Studio Backdrop (`$0` cloud cost)**: Installed `@imgly/background-removal` (`isnet` full-accuracy model) with tight alpha auto-trim (82% frame fill), automatic subject brightness detection, contrasting 1:1 studio backdrop (bright off-white for dark items, deep slate-charcoal for light items), and grounded contact shadow ellipse.
  - **Marketplace Polish, Listing Preview, Reference PDFs & Nonchalant AI Tone (`web/app/api/identify/route.ts`, `web/app/api/marketplace-listing/route.ts`, `web/app/api/marketplace-reply/route.ts`)**: Tightened identification to ignore small clutter and never guess unclear brand names; priced for fast 3–7 day local resale; added **Craigslist, Nextdoor, Mercari, and Poshmark** connectors; added hour-to-hour **Pickup Time Windows**; formatted AI Seller dates as `MM/DD` (no year) with a calm, nonchalant tone; added in-app **Marketplace Listing Preview** popup on Page 3 (with only `Retake` on Sell rows); added red `✕` delete buttons on Page 2; added dedicated **Your Reference Lists (PDF)** panel on Page 3 with separate **Keep Items PDF** and **Junk Pickup PDF** downloads; scoped Step 3 AI Auto-Responder to a 3-item test example.
* **Current State**: `main` compiles cleanly (`npx tsc --noEmit` passes with 0 errors); uncommitted changes ready to commit & push. Live on `http://localhost:3001` via Cloudflare Quick Tunnel.
* **Next Steps**:
  1. Add on-device **Scene-Change Gate** to cut `/api/identify` API calls by ~60%.
  2. Add **Move-Out Deadline** pricing mode and live **Net Cash Recovery** ticker (`$0` cloud cost).
  3. Persist studio photos to Cloudflare R2 / S3 and wire Step 3 orders & confirmed pickups to FastAPI/Postgres.

## 2026-12-07 - Session Wrap-up
* **Accomplished**:
  - **Mobile HTTPS Camera Fix & Live AI Scanning (`bb11995`)**: Diagnosed mobile `getUserMedia` HTTP restriction, added `window.isSecureContext` diagnostics, launched Cloudflare Quick Tunnel (`cloudflared`), and built `POST /api/identify` (`gemini-3.5-flash-lite`) with normalized `box_2d` bounding-box cropping (`1024px` canvas) and per-item cropped thumbnails across Steps 1–3 + **Save Photo** download on Step 3.
  - **Mobile UX Polish (`bb11995`, `17029a2`)**: Unified Step 1 scan controls into a single `Begin Scan` → `Stop` → `Resume` → `Stop` toggle + `Done` button with 2-second scan interval; moved `Continue to Orders & Dates` to the bottom of Step 2; moved Local Junk Removal providers above selected junk items; renamed `Copy & Open Post` to `Open Post`; consolidated the repeated Step 3 pricing description into a single header note; added `suppressHydrationWarning` in `web/app/layout.tsx` to silence Chrome on iOS hydration warnings.
  - **AI Marketplace Auto-Responder & Pickup Windows (`422a58b`, `0ef271e`, `93d8405`)**: Built `POST /api/marketplace-reply` with per-date Pickup Time Windows under the Step 3 calendar, nearest-$5 price rounding (`35$`, never spelling out "dollars"), casual human tone (`Hey`, no exclamation marks), non-repetitive price/condition handling, and firm-pricing enforcement.
* **Current State**: `main` (`93d8405`) is pushed and live on `http://localhost:3001` via Cloudflare HTTPS tunnel (`GEMINI_API_KEY` loaded from untracked `web/.env.local`).
* **Next Steps**:
  1. Persist cropped item photos to object storage (S3 / Supabase Storage) and link `image_url` to backend `InventoryItem` records.
  2. Add a **Confirmed Pickups** card + SMS/Push notification trigger when `pickupConfirmed: true` in `/api/marketplace-reply`.
  3. Continue mobile stress-testing across lighting conditions and multi-item rooms.

## 2026-12-06
- **Offline Test Fix** (`c48a666`): Stubbed `publish_listing_to_marketplace.delay` in `tests/test_listings.py` so all 17 backend `pytest` tests pass offline without a live Redis server.
- **PR #30** (`feat/web-guided-portal-and-publisher`): Redesigned `web/app/portal/page.tsx` into a black/white/gray 3-step guided flow (onboarding, camera permission modal, live rear-camera scan, disposition selector, marketplace connections, full-width calendar, 10-mile junk removal) and wired `publish_listing_to_marketplace` Celery task in `app/worker.py` + `app/routers/listings.py`.
- **PR #29** (`feat/web-admin-portal`): Added Admin Overview & Audit Logs UI at `web/app/admin/page.tsx` (`/admin`).
- **PR #28** (`feat/web-logistics-providers`): Added Logistics & Service Providers UI (`listInquiries`, `listPickups`, `listProviders`, `listBookings`, `createBooking`) to `web/lib/api.ts` and `web/app/portal/page.tsx`.
- **PR #27** (`feat/web-marketplace-listings`): Added Marketplace Listings draft & publish UI (`listListings`, `createListing`, `publishListing`) to `web/lib/api.ts` and `web/app/portal/page.tsx`.
- **PR #26** (`feat/web-room-video-upload`): Added Room Video Upload & AI Detection UI (`listRoomVideos`, `createVideoUpload`, `completeVideoUpload`) to `web/lib/api.ts` and `web/app/portal/page.tsx`.
- **PR #25** (`feat/ai-video-detection-pipeline`): Implemented `app/services/vision.py` (OpenCV keyframe extraction + Gemini Vision object detection) wired into `app/worker.py` (`process_room_video`) and `tests/test_vision_pipeline.py`.
- **PR #24** (`feat/web-partner-nav`): Added navigation link from `/partners` to `/portal` in `web/app/partners/page.tsx`.
- **PR #23** (`docs/okf-sync`): Synced `knowledge/backend/index.md` and `knowledge/app/index.md` with `pilot`, `partners`, E2E/pilot/partner tests, and `web/app/partners/page.tsx`.
- **PR #22** (`feat/web-partner-portal-page`): Added Enterprise & Insurance Partner Portal UI (`web/app/partners/page.tsx`).
- **PR #21** (`feat/web-pilot-metrics-ui`): Surfaced live Pilot Validation Metrics in `web/app/portal/page.tsx`.
- **PR #20** (`feat/web-pilot-and-partner-api`): Added typed `getPilotMetrics`, `getPartnerSummary`, and `createPartnerReferral` wrappers to `web/lib/api.ts`.
- **PR #19** (`feat/enterprise-partner-portal`): Added Enterprise & Insurance Partner Portal endpoints (`GET /partners/{id}/summary`, `POST /partners/{id}/referrals` in `app/routers/partners.py`) and `tests/test_partners.py`.

## 2026-12-05
- **PR #18** (`feat/pilot-metrics`): Added `GET /properties/{id}/pilot-metrics` (`app/routers/pilot.py`) and `tests/test_pilot.py` for Section 7 real-world pilot validation metrics.
- **PR #17** (`feat/second-foundation-ci-e2e`): Added end-to-end estate liquidation lifecycle & property-isolation test (`tests/test_e2e_lifecycle.py`).
- **PR #16** (`feat/frontend-api-portal`): Added typed Next.js API client (`web/lib/api.ts`) and Customer Portal UI (`web/app/portal/page.tsx`).
- **PR #15** (`feat/admin-and-partners`): Completed Milestone 10 — `PartnerOrganization` model, migration `0010`, `/admin/overview`, `/admin/audit-logs`, `/admin/partners`.
- **PR #14** (`feat/payments-and-reporting`): Completed Milestone 9 — `FinancialEntry` model, migration `0009`, `/properties/{id}/ledger`, `/properties/{id}/report`.
- **PR #13** (`feat/logistics-and-providers`): Completed Milestone 8 — `BuyerInquiry`, `PickupSchedule`, `ServiceProvider`, `ProviderBooking` models, migration `0008`.
- **PR #12** (`feat/marketplace-listings`): Completed Milestone 7 — `MarketplaceListing` model, migration `0007`, draft/publish endpoints with `sell` approval safeguard.
- **PR #11** (`feat/valuations-and-approvals`): Completed Milestone 6 — `ComparableSale`, `DispositionApproval` models, migration `0006`, median valuation & human-review safeguard.
- **PR #10** (`feat/inventory-and-ai-detection`): Completed Milestone 5 — `InventoryItem` model, migration `0005`, automatic human-review flagging.
- **PR #9** (`feat/video-uploads-processing`): Completed Milestone 4 — `RoomVideo` model, migration `0004`, S3 presigned URLs, Celery `process_room_video` task.
- **PR #8** (`feat/property-room-management`): Completed Milestone 3 — `Property`, `PropertyMember`, `Room` models, migration `0003`, property-level isolation.
- **PR #7** (`feat/auth-and-permissions`): Completed Milestone 2 — `User`, `AuditLog` models, migration `0002`, Argon2 + JWT auth, RBAC.
- **PR #1–#6**: Completed Milestone 1 — project charter, FastAPI/Docker/Postgres/Redis/S3 foundation, Next.js frontend, Backend CI (`ruff` + `pytest`), Alembic setup, and `render.yaml`.
