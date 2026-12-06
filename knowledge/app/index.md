---
type: Directory Index
title: Frontend App
description: Next.js 15 App Router frontend and typed API client.
---

# Frontend App

- **Landing Page**: `web/app/page.tsx` links to `/portal`.
- **Customer Portal**: `web/app/portal/page.tsx` provides auth, property/room management, inventory disposition approvals, clearance/financial reporting, and live Pilot Validation Metrics.
- **Partner Portal**: `web/app/partners/page.tsx` provides enterprise & insurance partner summary and family property referral submission.
- **API Client**: `web/lib/api.ts` provides typed `fetch` wrappers against `NEXT_PUBLIC_API_URL`.
