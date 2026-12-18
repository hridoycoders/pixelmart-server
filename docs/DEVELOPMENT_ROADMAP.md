# DEVELOPMENT ROADMAP – PixelMart

## Overview
Structured development phases covering every mandatory requirement, separated into frontend, backend, database, testing, and deployment categories. Explicit milestones for Buyer, Seller, and Admin dashboards.

## Final Architecture Decisions (Approved)

| Area | Final Decision |
|------|----------------|
| Authentication | Better Auth + `@better-auth/mongo-adapter`; database-backed sessions using supported default behavior (`sessions` collection), HttpOnly cookie verified against DB per request; string user IDs; roles buyer/seller/admin, default buyer, role server-controlled; seller only after admin approval; scrypt default; no `storeSessionInDatabase` |
| Payment | SSLCOMMERZ Hosted Payment Page, BDT stored as integer poisha, sandbox first / production later; server-side Session API, Success/Fail/Cancel callbacks, IPN + Order Validation API; idempotent; risk_level=1 delivery hold until admin release |
| AI | OpenAI API, backend-only (Express); `OPENAI_API_KEY` server-only, `OPENAI_MODEL` configurable; key never exposed to frontend; no AI calls in Phase 1 |
| File Storage | Private AWS S3 bucket; paid files never public; `fileId` = S3 object key; short-lived presigned URLs only after server-side purchase/ownership verification; no upload/download in Phase 1 |
| Checkout | One-page Checkout combining cart review, server-derived order summary, and payment initiation; preserves order/payment endpoints and formula; not implemented in Phase 1 |

---

## Phase 1: Project Setup & Infrastructure (Weeks 1-2)
**Goal**: Set up the foundational structure, configuration, and Better Auth integration.

### Frontend Tasks
- [ ] Initialize Next.js 14+ project with App Router
- [ ] Configure TypeScript with strict mode
- [ ] Set up Tailwind CSS with custom design tokens
- [ ] Install and configure shadcn/ui component library
- [ ] Set up Framer Motion for animations
- [ ] Create folder structure (components, lib, hooks, api, dashboard)
- [ ] Configure ESLint and Prettier
- [ ] Set up Next.js middleware for auth cookie verification

### Backend Tasks
- [ ] Initialize Node.js project with ES Modules
- [ ] Install and configure Express.js
- [ ] Set up MongoDB connection with Mongoose
- [ ] Install and configure Better Auth with MongoDB adapter (`mongodbAdapter(db)`, database-backed default sessions in `sessions`; no `storeSessionInDatabase`)
- [ ] Configure Better Auth database-backed session authentication with HttpOnly cookies (supported default behavior; verified against DB per request)
- [ ] Set up three user roles: Admin, Seller, Buyer (role NOT selectable during registration; server-controlled `additionalFields` default `'buyer'`, `input: false`)
- [ ] Set up folder structure (routes, models, middleware, services)
- [ ] Install Zod for request validation
- [ ] Configure environment variables (`.env.example` placeholders for Better Auth/MongoDB, `SSLCOMMERZ_ENV`, `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `AWS_REGION`, `AWS_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `SERVER_PUBLIC_URL`; no secrets committed)

### Database Tasks
- [ ] Define 6 Mongoose models (users, products, orders, payments, reviews, categories)
- [ ] Set up Better Auth schema with top-level `modelName` mappings (`user: { modelName: "users" }`, `session: { modelName: "sessions" }`, `account: { modelName: "accounts" }`)
- [ ] Create indexing strategy (unique email, role, isBlocked, sellerApplication, product status, etc.)
- [ ] Configure Mongoose timestamps/virtuals; Better Auth handles password hashing (scrypt default) in the Better Auth `accounts` collection (no `users.password` field)
- [ ] Define product status enum: ['pending', 'approved', 'rejected', 'archived'] default: 'pending'
- [ ] Define isActive boolean default: true (distinct from moderation status)

### Testing Milestones
- [ ] Unit tests for auth middleware pass
- [ ] Database connection validated with all 6 schemas
- [ ] Role-based middleware tested (buyer default, seller application flow)
- [ ] Environment variables configured correctly
- [ ] Product status field defaults verified (status: pending, not isApproved)

### Deployment Milestones
- [ ] Development environment running locally
- [ ] Vercel project initialized with Next.js App Router
- [ ] MongoDB Atlas cluster configured (development network access)

---

## Phase 2: Better Auth & Authentication Flow (Weeks 3-4)
**Goal**: Implement authentication flows, session persistence, and role enforcement.

### Frontend Tasks
- [ ] Implement login/logout page components
- [ ] Create protected route wrapper (uses Better Auth session cookie, verified against DB via Better Auth middleware)
- [ ] Implement role-based navigation hiding/showing (different UI for buyer/seller/admin)
- [ ] Create user profile page (read-only from verified session/DB, no role selection)
- [ ] Set up session persistence across page reloads (cookie re-verified on each request)
- [ ] Implement blocked-user enforcement UI (if blocked, show account message)

### Backend Tasks
- [ ] Implement Better Auth configuration with `@better-auth/mongo-adapter` and top-level `modelName` mappings (`users`, `sessions`, `accounts`)
- [ ] Implement Better Auth signup/login/logout endpoints with database-backed sessions and HttpOnly cookies (no client-supplied role)
- [ ] Implement `/api/auth/me` endpoint (returns user from DB, includes sellerApplication status)
- [ ] Create role verification middleware (checks DB role, never client-provided)
- [ ] Implement blocked-user enforcement middleware (check `users.isBlocked`)
- [ ] Implement seller application flow middleware
- [ ] Confirm password hashing uses Better Auth's default scrypt (not bcrypt); credential password stored in Better Auth `accounts` collection with `providerId: "credential"`

### Database Tasks
- [ ] Better Auth schema migrated to MongoDB with top-level `modelName` mappings (`users`, `sessions`, `accounts`)
- [ ] Test session persistence across page reloads
- [ ] Test role verification from database (not from cookie/session claims alone, but DB query)
- [ ] Test blocked-user enforcement on all routes
- [ ] Verify sellerApplication defaults to null for new users (not automatically 'pending')

### Testing Milestones
- [ ] Signup flow end-to-end test (no role field accepted, defaults to buyer)
- [ ] Login sets HttpOnly Better Auth session cookie, survives page reload (DB-backed session)
- [ ] `/api/me` returns authenticated user with correct role from DB
- [ ] Role middleware blocks unauthorized access (seller can't access buyer-only endpoints)
- [ ] Page reload survives auth check (cookie re-verified against DB)
- [ ] Blocked user cannot login or access any API endpoints
- [ ] sellerApplication: null default verified (not 'pending' for every user)

### Deployment Milestones
- [ ] Auth system works in development environment
- [ ] MongoDB Atlas connection configured (development mode)
- [ ] CORS configured for production deployment

---

## Phase 3: Seller Onboarding & Product Catalog (Weeks 5-6)
**Goal**: Implement seller application flow, product listing, and catalog features with correct product status.

### Frontend Tasks
- [ ] Seller application form page (buyer becomes seller)
- [ ] Dashboard navigation (buyer vs seller vs admin tabs)
- [ ] Product listing page with search bar and filters
- [ ] Product card component with image, title, price, status badge (pending/approved/rejected/archived)
- [ ] Pagination component (prev/next buttons)
- [ ] Filters component (category, price range, tags, file type, status, isActive)
- [ ] Sorting dropdown (price high/low, newest, most downloaded)
- [ ] Product detail page with description, preview, and purchase button
- [ ] Loading states and error boundaries

### Backend Tasks
- [ ] Implement Seller Application Mongoose path (`users.sellerApplication`)
- [ ] Create seller application endpoints (`POST /api/seller-apply`, `GET /api/seller-application`)
- [ ] Implement product CRUD routes (create requires `sellerApplication: 'approved'`; product status defaults to 'pending')
- [ ] Implement ownership middleware (seller owns their approved products)
- [ ] Implement product creation: new products have `status: 'pending'` by default
- [ ] Implement product preview images, tags, discount price, file type, file size
- [ ] Implement category reference model
- [ ] Implement text search index on title/description/tags
- [ ] Implement product moderation: admin can set status → 'approved' via API

### Database Tasks
- [ ] Add `sellerApplication: null` by default to users model (not 'pending' for every user)
- [ ] Add `sellerContactInfo` object to users model
- [ ] Add product fields: `status: enum ['pending', 'approved', 'rejected', 'archived']` default: 'pending'
- [ ] Add `isActive: boolean` default: true (distinct from status)
- [ ] Add product fields: `fileType`, `discountPrice`, `tags: [string]`, `previewImageUrl`, `previewImageIds`
- [ ] Add `isApproved` - DO NOT USE; use `status` field instead
- [ ] Create compound indexes for product search and filtering by status and isActive
- [ ] Migrate existing data if applicable

### Testing Milestones
- [ ] Seller application creates pending application in user document (sellerApplication: 'pending')
- [ ] Until approved, seller cannot create products (403 error) - but new products default to status 'pending'
- [ ] Product listing with pagination works, filtered by status and isActive
- [ ] Search returns filtered results (text index, tag filter, fileType filter, status filter, isActive filter)
- [ ] Filtering by category, price range, tags, status, isActive works
- [ ] Sorting by price/rating/downloadCount works
- [ ] Product creation: new products have status 'pending', sellerApplication: 'approved' required to change to 'approved'
- [ ] Update product: important edits require status → 'pending' then admin re-approval
- [ ] Admin can approve products via `POST /api/admin/products/:id/approve`

### Deployment Milestones
- [ ] Product catalog functional in dev environment
- [ ] Seller application flow works end-to-end
- [ ] Private AWS S3 storage reference implemented (`fileId` = S3 object key, private bucket, short-lived presigned URLs only after verified purchase/ownership; no public access; no upload/download in Phase 1)
- [ ] Product status defaults and moderation flow verified

---

## Phase 4: Cart, Orders & Payments (Weeks 7-8)
**Goal**: Implement purchase flow, cart management, and payment integration with multi-vendor order items.

### Frontend Tasks
- [ ] One-page Checkout experience combining cart review/edit, server-derived order summary, and payment initiation in one page (no multi-step checkout)
- [ ] Cart management UI within the one-page checkout/product flow (add/remove items, quantity adjustments)
- [ ] Order summary displays subtotal, `total = subtotal`, and platform commission only as seller-share deduction (10%; never added to buyer total; amounts formatted as BDT from integer poisha)
- [ ] Purchase entry: "Buy Now" adds product to cart and opens one-page checkout
- [ ] SSLCOMMERZ Hosted Payment Page redirect from checkout: initialize payment via backend, redirect browser to `paymentUrl` (`GatewayPageURL`); no embedded Easy Checkout JS
- [ ] Checkout result pages for Success/Fail/Cancel callback redirects that query `GET /api/payments/:orderId` for canonical status (never trust URL/form callback params as confirmation)
- [ ] Show pending/failed/cancelled/expired/unattempted states with retry option; show risk-verification hold message and block download UI when `deliveryHold: true`
- [ ] Order confirmation page
- [ ] User's order history page (buyer dashboard)
- [ ] Order detail page with status indicator
- [ ] Spinner/loading during purchase processing
- [ ] Download link access for purchased digital products (only when paid/verified and not on delivery hold; short-lived AWS S3 presigned URLs)

### Backend Tasks
- [ ] Implement Cart Mongoose structure (within request flow, not separate collection; `orders` collection with `type: 'cart'` and `status: 'draft'`)
- [ ] Create cart endpoints (`POST /api/cart`, `GET /api/cart`, `DELETE /api/cart/:itemId`)
- [ ] Implement order creation from cart (`POST /api/orders`)
- [ ] Order items stored in `orders.items` array with product references, price snapshots, sellerId per item
- [ ] Implement platform commission (10% of subtotal) tracking in BDT poisha
- [ ] Implement SSLCOMMERZ Hosted Payment Page integration (fixed provider; sandbox first, production later):
  - [ ] Server-side Session API call `POST https://sandbox.sslcommerz.com/gwprocess/v4/api.php` using server env credentials, server-generated unique `tran_id`, decimal BDT `total_amount` derived exactly from poisha, `currency=BDT`, `product_profile=non-physical-goods`, customer/product fields, and callback/IPN URLs
  - [ ] Return only `GatewayPageURL`/payment reference to client; never expose store credentials
- [ ] Implement payment callback endpoints for Success, Fail, Cancel URLs (`/api/payments/callback/success|fail|cancel`) as untrusted browser redirects that never confirm status from callback parameters alone
- [ ] Implement IPN endpoint (`POST /api/payments/ipn`, configured as `ipn_url`)
- [ ] Implement Order Validation API verification (`/validator/api/validationserverAPI.php` with `val_id`, `store_id`, `store_passwd`, `format=json`); require `VALID` or `VALIDATED`, validate `tran_id`, amount (poisha-exact), currency `BDT`, and `val_id`; reject `INVALID_TRANSACTION`/mismatch
- [ ] Handle all provider statuses appropriately: `VALID` → verified/paid after validation; `FAILED` → failed; `CANCELLED` → cancelled; `EXPIRED` → expired; `UNATTEMPTED` → unattempted; non-success keeps order pending (no download) and never downgrades paid orders
- [ ] Handle validated `risk_level = 1`: record payment/order with `deliveryHold: true`; block downloads until admin additional verification and `POST /api/admin/orders/:id/release-hold`
- [ ] Make payment processing idempotent for duplicate/concurrent IPN/callbacks (no duplicate earnings/commission/status regressions)
- [ ] Never trust frontend callback parameters as payment confirmation; server validates via Order Validation API and IPN

### Database Tasks
- [ ] Add `items` array to orders model ([{ productId, productTitle, price, quantity, sellerId, commission, sellerEarning }])
- [ ] Add `subtotal`, `platformCommission`, `total`, `paymentAmount` fields to orders model (BDT poisha)
- [ ] Add `paymentAmount` field (= `total` = `subtotal`, not subtotal + commission)
- [ ] Add `type: enum ['cart', 'normal']` to orders model (`'cart'` = active cart, `'normal'` = completed order)
- [ ] Add `isActiveCart: boolean` default: false (one active cart per buyer)
- [ ] Add `status: enum ['draft', 'pending', 'paid', 'failed', 'refunded']` default: 'draft' to orders model
- [ ] Add `deliveryHold: boolean` default: false, `deliveryHoldReleasedBy`, `deliveryHoldReleasedAt` to orders model for risk-level holds
- [ ] Update payments model: `provider: enum ['sslcommerz']`, unique `tranId`, validated `providerPaymentId` (`val_id`) partial unique index, `bankTranId`, `providerStatus`, `currency: 'BDT'`, `riskLevel`, `riskTitle`, `deliveryHold`
- [ ] Update payment status enum: `['pending', 'verified', 'failed', 'cancelled', 'expired', 'unattempted', 'refunded']`
- [ ] Add largest-remainder commission allocation utility (deterministic tie-breaker: lower item index) so Σ(item.commission) = order.platformCommission and Σ(item.sellerEarning) + order.platformCommission = subtotal
- [ ] Create compound indexes for buyer/seller order history with item seller references

### Testing Milestones
- [ ] Cart: add/remove items, subtotal updates correctly; `platformCommission: 0`, `total = subtotal` (commission calculated only at checkout)
- [ ] Purchase creates order with 'pending' status and items array with per-item sellerId, price snapshots, and largest-remainder commission/sellerEarning allocations
- [ ] SSLCOMMERZ sandbox Session API returns `GatewayPageURL`; payment initialization stores pending attempt with unique `tranId`, `currency: 'BDT'`, exact amount = subtotal
- [ ] Success/Fail/Cancel callback endpoints redirect browser correctly and cannot mark a payment verified/failed/cancelled from forged callback parameters
- [ ] IPN `VALID` requires Order Validation API `VALID`/`VALIDATED` and matching `tran_id`, exact BDT amount, currency, `val_id`; `INVALID_TRANSACTION`/mismatch rejected with no state change
- [ ] IPN `FAILED`, `CANCELLED`, `EXPIRED`, `UNATTEMPTED` update only payment attempt status appropriately; order remains pending, no download, retry allowed, paid orders never downgraded
- [ ] Payment `verified` updates order `status: 'paid'`, `paymentVerified: true`, `paymentAmount = subtotal`, and records `commissionAmount` once
- [ ] Validated `risk_level = 1` sets `deliveryHold: true` and blocks downloads until admin release after additional verification; `risk_level = 0` allows delivery
- [ ] Order history shows user's orders with correct items (price snapshots, sellerId per item)
- [ ] Payment failure/cancel/expire/unattempted handled gracefully (retry available, no download access)
- [ ] Download link accessible only after verified payment (`paymentVerified: true`, order status `'paid'`, `deliveryHold !== true`)
- [ ] Multi-vendor order: items with different sellerIds handled correctly
- [ ] Platform commission = Math.floor(subtotal × 0.10) calculated on subtotal only; buyer total = subtotal; BDT poisha conversion exact
- [ ] IPN/callback idempotency: duplicate notifications do not create duplicate payments, earnings, or commission and do not regress finalized state
- [ ] Admin-only refund endpoint updates order/payment to 'refunded'

### Deployment Milestones
- [ ] SSLCOMMERZ sandbox configured with server-only sandbox Store ID/password environment variables (`SSLCOMMERZ_ENV=sandbox`), public `SERVER_PUBLIC_URL` for callback/IPN URLs; no credentials committed
- [ ] End-to-end sandbox purchase flow works (cart → order → Session API Hosted Page → callbacks/IPN validation → download)
- [ ] Commission (10%) tracked correctly in orders and payments
- [ ] Payment amount = subtotal (not subtotal + commission), BDT only
- [ ] Production/live SSLCOMMERZ credentials and endpoints configured later (after sandbox verification) as a deliberate environment switch

---

## Phase 5: Reviews, AI Recommendations & Moderation (Weeks 9-10)
**Goal**: Add product reviews, AI recommendations, and moderation features.

### Frontend Tasks
- [ ] Review form on product detail page (rating 1-5, comment)
- [ ] Display publicly approved reviews with ratings (only `moderationStatus: 'approved'`)
- [ ] "People also bought" recommendation section
- [ ] Loading state for AI recommendations
- [ ] Buyer dashboard page with stats (total spent, order count, review count, wishlist count)
- [ ] Wishlist/toggle favorite functionality (using users.favorites array)

### Backend Tasks
- [ ] Implement Reviews Mongoose model (all schema fields + `moderationStatus`, `moderationReason`)
- [ ] Create review submission endpoint (`POST /api/reviews`)
- [ ] Implement uniqueness constraint (one review per user per product - unique compound index)
- [ ] Build OpenAI recommendation engine Express middleware (backend-only OpenAI API calls; server-only `OPENAI_API_KEY` and configurable `OPENAI_MODEL`; API key never exposed to frontend):
  - Uses product metadata (category, price range, tags)
  - Uses review data (high-rated products)
  - Uses order history (similar buyers bought similar products)
- [ ] Implement `/api/products/recommendations` endpoint
- [ ] Implement review moderation endpoints (`GET /api/admin/reviews`, `POST /api/admin/reviews/:reviewId/moderate` with `moderationStatus: 'approved'|'rejected'` and optional `moderationReason`)
- [ ] Implement OpenAI provider configuration through server environment variables (`OPENAI_API_KEY`, `OPENAI_MODEL`); no AI calls in Phase 1

### Database Tasks
- [ ] Add `moderationStatus: enum ['pending', 'approved', 'rejected']` default `'pending'` and `moderationReason: string` to reviews model (no boolean moderation field)
- [ ] Add unique compound index on `productId + buyerId` (prevents duplicate reviews)
- [ ] Do NOT add `isVerifiedPurchase` as default true; default to false, verified via order lookup at read time
- [ ] Migrate existing data if applicable

### Testing Milestones
- [ ] Review creation requires verified purchase: order exists with `buyerId`, `paymentVerified: true`, `status: 'paid'`, and `items.$elemMatch: { productId }`
- [ ] Duplicate review prevention works (unique `productId + buyerId` index)
- [ ] Public product reviews display only `moderationStatus: 'approved'` reviews
- [ ] Recommendations show relevant products (category/purchase history based)
- [ ] Review moderation (approve/reject via `moderationStatus`) works for admin; review default is `'pending'`
- [ ] Wishlist/favorite toggle works (users.favorites array)
- [ ] `isVerifiedPurchase` defaults to false in DB; verified at read time from paid order records

### Deployment Milestones
- [ ] Recommendations endpoint returns suggestions
- [ ] Review system stable
- [ ] Wishlist functionality works across sessions

---

## Phase 6: Dashboard & Admin Features (Weeks 11-12)
**Goal**: Build dashboards for all three roles with MongoDB aggregation.

### Frontend Tasks (Admin Dashboard)
- [ ] Admin navigation menu (role-checked, only shows for admin)
- [ ] Dashboard overview page with key stats (MongoDB aggregation)
- [ ] Revenue chart/graph (using chart.js or framer-motion visualizations)
- [ ] Users management table (list, search, role filtering)
- [ ] Orders management table with status filters
- [ ] Risk-hold review queue/action for `deliveryHold: true` orders (additional verification before `POST /api/admin/orders/:id/release-hold`)
- [ ] Products management interface (approve/reject/archive products)
- [ ] Export data functionality (CSV/JSON export)

### Frontend Tasks (Seller Dashboard)
- [ ] Seller navigation menu (role-checked, only shows for approved sellers)
- [ ] Seller dashboard overview (sales, revenue, platform commission deducted from seller share)
- [ ] Products management interface (own products only, edit/delete, status: pending/approved/rejected/archived)
- [ ] Order management (own orders, status updates)
- [ ] Earnings/payout summary (totalSales, totalRevenue = sum of item.sellerEarning, totalCommission = sum of item.commission / platform share)

### Frontend Tasks (Buyer Dashboard)
- [ ] Buyer navigation menu (role-checked, only shows for buyer)
- [ ] Buyer dashboard overview (total spent, average order value, order count)
- [ ] Order history with filters (status, date range)
- [ ] Download previously purchased digital products (after paymentVerified: true)
- [ ] Wishlist/favorites page
- [ ] Review history (reviews written by buyer)

### Backend Tasks (Admin Dashboard Aggregation)
- [ ] Implement Dashboard stats aggregation pipeline across all 6 collections
- [ ] Metrics: total users, sellers, buyers counts
- [ ] Total products, orders, revenue calculation
- [ ] Total platform commission earned
- [ ] Recent orders count (last 30 days)
- [ ] Top products by sales ranking
- [ ] Admin order management endpoints including admin-only refunds and risk-hold release (`POST /api/admin/orders/:id/release-hold`) after additional verification
- [ ] Recent activity feed

### Backend Tasks (Seller Dashboard Stats)
- [ ] Aggregation filtered by seller's own products/orders (filtered by sellerId from order items)
- [ ] Metrics: total sales (count of items where sellerId matches), total revenue (sum of item.sellerEarning), totalCommission (sum of item.commission / platform share deducted from seller's subtotals)
- [ ] Top products by sales (own products only)
- [ ] Pending vs paid order counts
- [ ] Recent payout estimates

### Backend Tasks (Buyer Dashboard Stats)
- [ ] Aggregation filtered by buyer's own activity (filtered by buyerId)
- [ ] Metrics: total spent (poisha), total orders count
- [ ] Average order value calculation
- [ ] Review count (number of reviews written)
- [ ] Wishlist/favorites count
- [ ] Recent orders list with details

### Database Tasks
- [ ] Optimize aggregation pipelines for performance (< 500ms)
- [ ] Ensure all 6 collections contribute appropriately to each dashboard type
- [ ] Create aggregation helper functions (admin, seller, buyer variants)

### Testing Milestones
- [ ] Dashboard stats use MongoDB aggregation (not client-side looping)
- [ ] Stats page loads correctly for admin role only
- [ ] Seller dashboard stats show only own data (filtered by sellerId from order items)
- [ ] Buyer dashboard stats show only own activity (filtered by buyerId)
- [ ] Aggregation queries performant (< 500ms for all three dashboard types)
- [ ] Users management CRUD works (admin only)
- [ ] Products approval/rejection/archival works (admin moderation flow)
- [ ] Product status moderation: pending → approved/rejected/archived

### Deployment Milestones
- [ ] Admin dashboard accessible only to admin role
- [ ] Seller dashboard accessible only to approved sellers (sellerApplication: approved)
- [ ] Buyer dashboard accessible only to buyer role
- [ ] Aggregation queries performant on production data volume

---

## Phase 7: Optimization, Testing & Deployment (Weeks 13-14)
**Goal**: Full testing, performance optimization, and production deployment.

### Frontend Tasks
- [ ] Performance optimization (image optimization, code splitting, dynamic imports)
- [ ] Mobile responsiveness for all pages and dashboards
- [ ] Accessibility audit (a11y) - WCAG 2.1 compliance
- [ ] Framer Motion animations polish (focus states, transitions)
- [ ] Error boundaries and fallback UIs for all dashboards
- [ ] Mobile menu for navigation (buyer/seller/admin role-based)

### Backend Tasks
- [ ] Performance optimization (index tuning, query optimization for aggregations)
- [ ] Rate limiting on all API endpoints (per-role limits)
- [ ] Input validation on all routes (Zod schemas complete)
- [ ] Error handling middleware (centralized, no stack trace to production user)
- [ ] Logging middleware (request correlation, performance metrics)
- [ ] AI fallback handling (when provider unavailable, return trending products)

### Database Tasks
- [ ] Final indexing review (all compound indexes, text indexes, unique constraints)
- [ ] Aggregation performance tuning
- [ ] Backup strategy for MongoDB data

### Testing Milestones
- [ ] Full test suite: unit + integration + e2e across all three roles
- [ ] 90%+ test coverage on critical paths (auth, products, orders, payments, reviews)
- [ ] Security penetration testing (XSS, CSRF, role bypass, injection attempts)
- [ ] Cross-browser compatibility (Chrome, Firefox, Safari, Edge)
- [ ] Load testing for dashboard aggregation (simulate concurrent admin users)
- [ ] Blocked-user enforcement tested (ensure blocked user cannot access any endpoint)
- [ ] Seller application flow tested (pending/approved/rejected paths)
- [ ] Product status moderation tested (pending → approved/rejected/archived)
- [ ] SSLCOMMERZ IPN/callback validation, status handling (VALID/FAILED/CANCELLED/EXPIRED/UNATTEMPTED), idempotency, and risk-hold release tested end-to-end

### Deployment Milestones
- [ ] Vercel deployment with Preview URLs for each feature phase
- [ ] Environment variables configured (no secrets in code, .env.production, .env.staging)
- [ ] Custom domain setup (if applicable)
- [ ] Monitoring and error tracking setup (Sentry or similar)
- [ ] Production launch with all three dashboards functional
- [ ] Post-deployment verification: buyer can buy, seller can sell (if approved), admin can moderate

---

## Phase Gates (Go/No-Go Criteria)

| Phase | Go Criteria |
|-------|-------------|
| Phase 1 | Next.js + Tailwind working; Phase 1 infrastructure (server health check, Better Auth foundation config with `mongodbAdapter(db)`, top-level `modelName` mappings and DB-backed default sessions; `.env.example` without secrets); MongoDB connection verified only when valid credentials are available; 6 Mongoose schemas/collections remain Phase 1+ database work (not yet created in Phase 1 scaffold) |
| Phase 2 | Auth survives page reloads, role verification from DB (not client), blocked-user enforcement, seller application flow, `sellerApplication: null` default (not `'pending'`) |
| Phase 3 | Product listing with search/filter/sort/paginate, `status` and `isActive` filtering, product creation defaults to `status: 'pending'`, seller application null default verified, re-approval on important product edits |
| Phase 4 | Cart (`type: 'cart'`, `status: 'draft'`) total = subtotal and `platformCommission: 0` until checkout; one-page Checkout combines cart review, server-derived order summary, and SSLCOMMERZ payment initiation; order creation creates items array (price snapshots, sellerId per item, largest-remainder commission/sellerEarning allocations); SSLCOMMERZ Hosted Payment Page Session API (sandbox first, BDT), Success/Fail/Cancel callback URLs (untrusted), IPN endpoint with Order Validation API validation of `tran_id`/amount/currency/status and idempotent processing; statuses VALID/FAILED/CANCELLED/EXPIRED/UNATTEMPTED handled; `paymentAmount = total = subtotal`; commission recorded once; risk_level=1 delivery hold until admin release; download after verified purchase and no hold via short-lived AWS S3 presigned URLs; multi-vendor items handled; admin-only refunds |
| Phase 5 | Reviews require verified purchase (paid + paymentVerified order with matching product item), duplicate prevention, `moderationStatus` moderation (public approved only), OpenAI backend-only recommendations return sanitized products, `isVerifiedPurchase` defaults to false and is computed at read time, wishlist/favorites works |
| Phase 6 | Admin dashboard stats use aggregation (all 6 collections), seller dashboard shows own data only (filtered by `item.sellerId`), buyer dashboard shows own activity only (filtered by `buyerId`), role-based access verified, product moderation (approve/reject/archival) |
| Phase 7 | Full test suite passing (all 3 roles), performance acceptable (< 500ms aggregations), production deploy successful |

---

## Role-Based Milestone Summary

| Milestone | Buyer | Seller (pending approval) | Seller (approved) | Admin |
|-----------|-------|--------------------------|-------------------|-------|
| Phase 1 Setup | ✓ | ✓ | ✓ | ✓ |
| Phase 2 Auth | ✓ | ✓ (login, but limited) | ✓ | ✓ |
| Phase 3 Products | ✓ (browse, approved + active only) | ✗ (application pending, status: pending if seller) | ✓ (create products status: pending, manage own) | ✓ (moderate status) |
| Phase 4 Cart/Orders | ✓ (cart, purchase, download after payment) | ✗ | ✓ (own sales, net earnings after commission deduction, 90% base share) | ✓ (all orders, refunds) |
| Phase 5 Reviews | ✓ (write if verified purchase; read approved) | ✗ | ✗ (buyer role required; may read approved) | ✓ (moderate all; admin queue) |
| Phase 6 Dashboards | ✓ (own stats) | ✓ (own sales if approved) | ✓ (full stats) | ✓ (all metrics) |
| Phase 7 Deployment | ✓ | ✓ (if approved by launch) | ✓ | ✓ |

---