# MovingOn: AI-Powered Estate Liquidation

## Vision
Help families clear a deceased loved one's home with minimal effort through a simple, secure workflow for property setup, room walkthroughs, inventory, valuation, family approvals, sales, donations, removal, scheduling, and final financial reporting. Revenue is primarily a flat service fee.

## Customer workflow
1. Create an account, register a property, and invite authorized family members.
2. Record room-by-room walkthroughs and review the generated inventory.
3. Research comparable sales and review valuation recommendations.
4. Approve each item's sale, retention, donation, or removal.
5. Coordinate listings, buyer communication, pickup, providers, payments, and final reporting.

## Architecture direction
- Frontend: Next.js / React
- API: Python / FastAPI
- Persistence: PostgreSQL with migrations
- Media: S3-compatible object storage
- Background work: Redis / Celery
- AI: multimodal video and image processing, with human review for uncertain or potentially valuable items
- Future integrations: managed authentication, Stripe, calendar services, monitoring, and deployment hosting

Architecture remains modular. Backend rules enforce permissions, approvals, and financial controls; AI recommendations never authorize irreversible actions.

## Required safeguards
- Property-level data isolation, role-based access, encryption, and audit logs
- Secure media access, backup and restoration, and retention/deletion policies
- Payment verification, fraud controls, and authority verification
- No sale or disposal without appropriate authorization

## Delivery standard
Build sequentially from infrastructure through authentication, property/room management, media processing, inventory, valuation, approvals, listings, logistics, financial reporting, administration, and partner integrations. Do not describe a feature as operational until it is implemented and verified. The final objective is a commercially operable multi-property platform, not a visual demo.

## Pilot measures
Inventory and valuation accuracy, room time, listings, sale conversion, proceeds, removal expenses, labor, customer satisfaction, and automation rate.
