---
type: Chronological Log
title: MovingOn Session & Architecture Log
description: Reverse-chronological log of milestones, migrations, and pull requests.
---

# MovingOn Log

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
