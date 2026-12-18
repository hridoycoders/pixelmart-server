# PixelMart — Final Documentation & Repository Consistency Audit Report

## 1. Scope

Documentation and repository finalization only. No application code, frontend components, backend source files, Mongoose models, API handlers, or application features were created.

**Latest architecture decision update:** Payment gateway finalized as **SSLCOMMERZ** (currency **BDT**, **Hosted Payment Page** integration, **Sandbox first / Production later**); the pending Stripe vs SSLCOMMERZ decision was removed across all six Server `docs/` files and stale README notes were updated. See Section 2A.

Exactly **two GitHub repositories** are maintained as independent repositories with their own histories:

| Repository | URL | Branch |
|------------|-----|--------|
| Client | https://github.com/hridoycoders/pixelmart-client | `master` |
| Server | https://github.com/hridoycoders/pixelmart-server | `master` |

The root documentation folder is **not** a Git repository and has no remote. The six central architecture documents are maintained in the Server repository under `docs/` and are linked from the Client README. Root copies are working documentation only.

## 2. Issues Found and Corrections Made

### Payment formula
- Removed all contradictory statements that buyer total was `subtotal + platformCommission`.
- Standardized everywhere to:
  - `subtotal = Σ(price × quantity)`
  - `platformCommission = Math.floor(subtotal × 0.10)`
  - `sellerNetEarning = subtotal − platformCommission`
  - `total = subtotal`
  - `paymentAmount = total = subtotal`
- Clarified buyer pays `subtotal` only; 10% platform commission is deducted from seller share, never added to buyer total.
- Preserved and documented largest-remainder commission allocation with deterministic tie-breaker (lower item index), including reconciliation checks: `Σ(item.commission) = order.platformCommission` and `Σ(item.sellerEarning) + order.platformCommission = subtotal`.
- Fixed cart totals: cart stores `platformCommission: 0` and `total = subtotal`; commission is calculated at order creation.
- Fixed API order examples, payment records, dashboard metrics, roadmap tasks, and requirement checklist formulas. Added missing product `title` field to the schema and included it in the text index.

### Review moderation
- Replaced all outdated boolean review moderation references with `moderationStatus: enum ['pending', 'approved', 'rejected']` (default `'pending'`).
- Updated review creation/update/delete, public listing (approved reviews only), admin moderation queue, and moderation endpoint request (`moderationStatus` + optional `moderationReason`).
- Preserved verified-purchase checks as read-time lookups against paid orders (`buyerId`, `paymentVerified: true`, `status: 'paid'`, `items.$elemMatch: { productId }`) and default `isVerifiedPurchase: false`.

### Better Auth
- Verified against official Better Auth documentation and corrected documentation:
  - Adapter package/import: `@better-auth/mongo-adapter` → `mongodbAdapter`.
  - Top-level model mappings: `user: { modelName: "users" }`, `session: { modelName: "sessions" }`, `account: { modelName: "accounts" }`.
  - Removed unsupported `storeSessionInDatabase` option.
  - Documented default password hashing as **scrypt** (not bcrypt), stored in Better Auth `accounts` collection with `providerId: "credential"` (not `users.password` or `accessToken`).
  - Preserved string Better Auth user IDs throughout application references.
  - Preserved six application collections separate from Better Auth persistence collections.
  - Preserved server-controlled roles, default `buyer`, and seller role only after admin approval.

### 2A. SSLCOMMERZ Architecture Decision Update (Current)

- Finalized provider: **SSLCOMMERZ** only (Stripe removed from scope), currency **BDT**, integration **Hosted Payment Page**, environment **Sandbox first, Production later**.
- Documented server-side **Session API** initialization via `POST {SSLCOMMERZ base}/gwprocess/v4/api.php` with server-generated unique `tran_id`, exact decimal BDT `total_amount` derived from integer poisha, `currency=BDT`, and mandatory product/customer fields; client redirects to `GatewayPageURL` (no Easy Checkout script, no client secrets).
- Documented **Success, Fail and Cancel callback URLs** (`/api/payments/callback/success`, `/api/payments/callback/fail`, `/api/payments/callback/cancel`) as untrusted browser redirects; client result pages read canonical status via `GET /api/payments/:orderId`.
- Added documented **IPN endpoint** (`POST /api/payments/ipn`) and **Order Validation API** verification (`GET {SSLCOMMERZ base}/validator/api/validationserverAPI.php` with `val_id`, `store_id`, `store_passwd`, `format=json`): require response status `VALID` or `VALIDATED`, reject `INVALID_TRANSACTION`, and validate `tran_id`, exact amount in BDT/poisha, `currency`/`currency_type = BDT`, and `val_id` before marking payment verified.
- Documented status handling: `VALID` → verified/paid after validation; `FAILED` → failed; `CANCELLED` → cancelled; `EXPIRED` → expired; `UNATTEMPTED` → unattempted. Non-success updates only the payment attempt, keeps order `pending`, blocks delivery, allows retry, and never downgrades paid orders.
- Documented **risk_level = 1** handling: validated payment/order recorded with `deliveryHold: true` on payment and order; digital downloads blocked until admin completes additional verification and calls `POST /api/admin/orders/:id/release-hold`. Missing/unrecognized risk level is treated conservatively as a hold.
- Documented **idempotency**: unique `payments.tranId` per attempt and partial unique `payments.providerPaymentId` (validated `val_id`), guarded atomic transitions; duplicate IPNs/callbacks cannot duplicate payments, seller earnings, or commission or regress finalized state.
- Documented server-only environment variables `SSLCOMMERZ_ENV`, `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SERVER_PUBLIC_URL`; sandbox credentials used during development, production credentials configured later; no `.env` or secrets committed.
- Preserved payment formula everywhere with BDT poisha internally: `subtotal = Σ(price × quantity)`, `platformCommission = Math.floor(subtotal × 0.10)`, `sellerNetEarning = subtotal − platformCommission` (90% base share), `total = subtotal`, `paymentAmount = total = subtotal`; largest-remainder per-item allocation unchanged. Buyer pays subtotal only.
- Updated API endpoint numbering/cross-references, permission tables, admin release-hold action, download conditions (`deliveryHold !== true`), schema fields/enums/indexes, roadmap phases/tests, requirement checklist, and consistency tables.
- Removed stale "Stripe or SSLCommerz pending" notes from Server README and Client README (Client change limited to the one stale pending-decision line).

### Payment API security
- Replaced generic webhook request-body `signature` field and Stripe/SSLCommerz pending language with finalized SSLCOMMERZ official verification:
  - Browser Success/Fail/Cancel callbacks are untrusted redirects and never confirm payment by themselves.
  - IPN endpoint `POST /api/payments/ipn` validates successful transactions via official Order Validation API/store credentials.
- Clarified client requests cannot mark payments verified.
- Added idempotency by unique `tranId` and validated `providerPaymentId` (`val_id`); duplicate processing cannot create duplicate earnings or commission.
- Added transaction ID (`tran_id`/`val_id`), exact BDT amount, and currency validation against initialized payment/order.
- Ensured `paymentAmount = subtotal` and `commissionAmount` recorded once; preserved failed/cancelled behavior and extended consistent behavior to `expired` and `unattempted` payment-attempt statuses.
- Made refunds admin-only via `POST /api/admin/orders/:id/refund` updating order/payment to `'refunded'`.

### API documentation
- Standardized base URL and all endpoints to `/api/` prefix (including admin, downloads, recommendations, role permission table, and cross-references).
- Removed `bankDetails` from seller contact info response sample.
- Standardized download endpoints: `GET /api/downloads/history` and `GET /api/downloads/:productId`; documented verified-purchase ownership enforcement and signed time-limited URLs.
- Updated product create/update fields to match schema (`title`, `shortDescription`, `fullDescription`, `price`, `discountPrice`, `categoryId`, `fileType`, `tags`) with server-managed fields excluded from client input.
- Removed top-level `orders.sellerId` and updated multi-vendor examples with string `sellerId` per item and largest-remainder allocation.
- Standardized review moderation endpoint and added admin review queue.
- Added pagination/filter conventions and consistent error response table.
- Fixed admin seed/management notes (block/unblock buyer/seller; protect admin accounts).
- Preserved all existing mandatory endpoint functionality (39+ documented endpoints).

### Cross-document consistency
- Aligned cart lifecycle to `type: 'cart'` + `status: 'draft'`; removed old `type: 'draft'` references.
- Aligned order status enum to `['draft', 'pending', 'paid', 'failed', 'refunded']`; payment status includes cancelled.
- Aligned `orders.sellerId` removal, review moderation, download paths, payment webhook security, dashboard stats metrics, and environment variable documentation.
- Added environment variable documentation (server-only secrets, only `NEXT_PUBLIC_API_URL` public on client; no `.env` committed).
- Preserved unresolved decisions as pending rather than inventing answers.

### Repository cleanup
- Updated both `.gitignore` files to ignore `.env`, `.env.*`, `.env.local`, `.env.development.local`, `.env.production.local`, `.env.test.local`, `node_modules`, `.next`, `dist`, `build`, `coverage`, `logs`, and IDE files.
- Updated Client README to link to central architecture docs in the Server repository (`docs/`), without referencing unavailable local files.
- Added central docs to Server repository under `docs/` with README links.
- Verified no secrets, environment files, or application source files are tracked.

## 3. Files Modified / Added

| File | Location | Change |
|------|----------|--------|
| `DATABASE_SCHEMA.md` | Server `docs/` (and root working copy) | Better Auth config, payment formula, review moderation, product title, cart/order/payment consistency; latest SSLCOMMERZ payment schema/statuses/indexes, BDT poisha, risk hold |
| `PROJECT_ARCHITECTURE.md` | Server `docs/` (and root working copy) | Better Auth, payments, reviews, download endpoints, env vars, consistency report; latest SSLCOMMERZ Hosted Payment Page architecture, callbacks/IPN/Order Validation/status/risk-hold rules |
| `API_DOCUMENTATION.md` | Server `docs/` (and root working copy) | Full API consistency audit and corrections; latest SSLCOMMERZ initialize/callbacks/IPN/admin release-hold endpoints, BDT amounts, validation logic |
| `DEVELOPMENT_ROADMAP.md` | Server `docs/` (and root working copy) | scrypt, moderationStatus, cart/order/payment formulas, allocation task, phase gates; latest SSLCOMMERZ sandbox/validation/status/risk-hold tasks |
| `REQUIREMENT_CHECKLIST.md` | Server `docs/` (and root working copy) | Payment/webhook/review moderation/download/currency consistency; latest SSLCOMMERZ requirements, validation/status/risk-hold/security checks |
| `FINAL_REPORT.md` | Server `docs/` (and root working copy) | This report including SSLCOMMERZ decision update and pending decisions |
| `README.md`, `.gitignore` | Client repository | Docs links and ignore rules; latest one-line stale pending-payment-decision cleanup |
| `README.md`, `.gitignore` | Server repository | Docs links and ignore rules; latest SSLCOMMERZ payment summary and pending decisions |
| `docs/` (six files) | Server repository | Central architecture documentation location with latest SSLCOMMERZ update |

## 4. Consistency Confirmation

- All six documentation files are consistent with each other and with the database schema.
- No contradictory payment formula, review moderation field, Better Auth option, seller ID strategy, or endpoint prefix remains.
- SSLCOMMERZ is documented consistently as the finalized provider (BDT, Hosted Payment Page, sandbox first, production later) with callbacks, IPN, Order Validation API checks, status handling, idempotency, and risk-hold delivery blocking.
- No pending Stripe vs SSLCOMMERZ decision remains in docs or READMEs.
- All mandatory assignment requirements are preserved.
- All `[ ]` checklist items remain unchecked (planning/documentation only).
- No application code was written at any point.

## 5. Git Results (Verified Against Remotes)

| Repository | Branch | Commit | Push Result |
|------------|--------|--------|-------------|
| Client | `master` | Client README pending-decision cleanup commit (see repository history / final response) | Pushed safely to `origin/master`; no force push |
| Server | `master` | SSLCOMMERZ documentation update commit (see repository history / final response) | Pushed safely to `origin/master`; no force push |

- Client remote: `https://github.com/hridoycoders/pixelmart-client.git`
- Server remote: `https://github.com/hridoycoders/pixelmart-server.git`
- No third repository or third remote was created. Root folder has no remote and is not pushed.

## 6. Remaining Unresolved Decisions (Pending)

1. **Better Auth session storage**: configuration choice beyond documented supported options.
2. **AI provider**: OpenAI, Anthropic, or other (pending; via environment variables).
3. **Storage provider**: Vercel Blob, AWS S3, or self-hosted (pending; affects `fileId` format).
4. **Checkout flow**: one-page vs multi-step (pending UI/UX decision; payment provider is finalized as SSLCOMMERZ Hosted Payment Page).
5. **SSLCOMMERZ live production enablement**: sandbox store credentials are used during development; production/live store credentials and live endpoint switch are configured later via server environment variables only (not a provider choice).

## 7. Readiness for Phase 1

PixelMart is ready to begin Phase 1 development. Documentation, repository structure, `.gitignore` rules, and security/consistency foundations are complete. SSLCOMMERZ sandbox credentials/configuration are required before Phase 4 payment implementation; live credentials come later. No application implementation has started.
