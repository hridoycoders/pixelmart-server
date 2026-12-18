# PixelMart Server

Backend repository for the PixelMart digital product marketplace.

## Technology Stack
- **Runtime**: Node.js with ES Modules
- **Framework**: Express.js with modular architecture
- **Database**: MongoDB with Mongoose ODM
- **Authentication**: Better Auth with `@better-auth/mongo-adapter` (default scrypt password hashing)
- **API**: RESTful endpoints with consistent `/api/` prefix and error handling
- **AI**: Express backend AI-powered product recommendations
- **Payment**: SSLCOMMERZ Hosted Payment Page integration (BDT, sandbox first; production/live later)

## Architecture Documentation

The central architecture documentation is maintained in this repository under [`docs/`](./docs):

- [PROJECT_ARCHITECTURE.md](./docs/PROJECT_ARCHITECTURE.md) — Full system architecture
- [DATABASE_SCHEMA.md](./docs/DATABASE_SCHEMA.md) — MongoDB collection schemas (6 application collections)
- [API_DOCUMENTATION.md](./docs/API_DOCUMENTATION.md) — API reference
- [DEVELOPMENT_ROADMAP.md](./docs/DEVELOPMENT_ROADMAP.md) — Implementation roadmap
- [REQUIREMENT_CHECKLIST.md](./docs/REQUIREMENT_CHECKLIST.md) — Assignment requirements
- [FINAL_REPORT.md](./docs/FINAL_REPORT.md) — Consistency audit report

The root documentation folder is not a separate Git repository; `docs/` in this Server repository is the central location. The Client README links to these files.

## Repository Responsibilities
- Express.js backend API implementation (planned; not yet implemented)
- Better Auth configuration with `@better-auth/mongo-adapter`, top-level `modelName` mappings (`users`, `sessions`, `accounts`), and default scrypt hashing
- JWT/session authentication with HttpOnly cookies
- Role-Based Access Control (RBAC) for Admin, Seller, Buyer — roles server-controlled; new users default to buyer; seller role only after admin approval
- Product CRUD with moderation lifecycle (`pending` default → `approved`/`rejected`/`archived`), public listing requires `status: 'approved'` AND `isActive: true`
- Multi-vendor order management with per-item `sellerId` and price snapshots (no top-level `orders.sellerId`)
- Cart as draft orders in `orders` collection (`type: 'cart'`, `status: 'draft'`)
- SSLCOMMERZ Hosted Payment Page payments (BDT, sandbox first, production later): server-side Session API initialization, Success/Fail/Cancel callback URLs (untrusted browser redirects), IPN endpoint, Order Validation API validation of `tran_id`/amount/currency/status, idempotent processing, status handling for `VALID`/`FAILED`/`CANCELLED`/`EXPIRED`/`UNATTEMPTED`, and `risk_level = 1` delivery hold until admin verification release
- Payment formula: `subtotal = Σ(price × qty)`, `platformCommission = Math.floor(subtotal × 0.10)`, `sellerNetEarning = subtotal − platformCommission`, `total = subtotal`, `paymentAmount = total`; buyer pays subtotal only
- Largest-remainder commission allocation per item with deterministic tie-breaker, reconciling with order-level commission
- Admin-only refunds updating order/payment to `refunded`
- Reviews: verified-purchase check at read time from paid orders, `isVerifiedPurchase` defaults false, `moderationStatus: enum ['pending','approved','rejected']` default `pending`, admin moderation queue
- Private storage references (`fileId`) and signed time-limited download URLs with verified-purchase ownership checks
- MongoDB indexing strategy and aggregation pipelines for Admin/Seller/Buyer dashboards, plus AI recommendation logic and environment-variable configuration

## Getting Started
Application code is not yet implemented. Phase 1 setup will initialize the Node.js/Express project here.

## Notes
- This repository contains only server-side setup/docs; no application source code has been written yet.
- Frontend implementation belongs in [pixelmart-client](https://github.com/hridoycoders/pixelmart-client).
- No `.env` or secret files are tracked; see `docs/PROJECT_ARCHITECTURE.md` for environment variable planning.
- Payment gateway is finalized as SSLCOMMERZ (BDT, Hosted Payment Page, sandbox first); remaining pending decisions (AI provider, storage provider, checkout flow, Better Auth session storage, and later production SSLCOMMERZ live credentials) are documented in `docs/FINAL_REPORT.md`.
