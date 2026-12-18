# DEVELOPMENT ROADMAP – PixelMart

## Overview
Structured development phases covering every mandatory requirement, separated into frontend, backend, database, testing, and deployment categories. Explicit milestones for Buyer, Seller, and Admin dashboards.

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
- [ ] Install and configure Better Auth with MongoDB adapter
- [ ] Configure JWT authentication with HttpOnly cookies
- [ ] Set up three user roles: Admin, Seller, Buyer (role NOT selectable during registration)
- [ ] Set up folder structure (routes, models, middleware, services)
- [ ] Install Zod for request validation
- [ ] Configure environment variables (.env.example)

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
- [ ] Create protected route wrapper (uses JWT cookie, Better Auth middleware)
- [ ] Implement role-based navigation hiding/showing (different UI for buyer/seller/admin)
- [ ] Create user profile page (read-only from JWT, no role selection)
- [ ] Set up session persistence across page reloads (cookie re-verified on each request)
- [ ] Implement blocked-user enforcement UI (if blocked, show account message)

### Backend Tasks
- [ ] Implement Better Auth configuration with `@better-auth/mongo-adapter` and top-level `modelName` mappings (`users`, `sessions`, `accounts`)
- [ ] Implement JWT signup/login/logout endpoints
- [ ] Implement `/api/auth/me` endpoint (returns user from DB, includes sellerApplication status)
- [ ] Create role verification middleware (checks DB role, never client-provided)
- [ ] Implement blocked-user enforcement middleware (check `users.isBlocked`)
- [ ] Implement seller application flow middleware
- [ ] Confirm password hashing uses Better Auth's default scrypt (not bcrypt); credential password stored in Better Auth `accounts` collection with `providerId: "credential"`

### Database Tasks
- [ ] Better Auth schema migrated to MongoDB with top-level `modelName` mappings (`users`, `sessions`, `accounts`)
- [ ] Test session persistence across page reloads
- [ ] Test role verification from database (not from JWT payload alone, but DB query)
- [ ] Test blocked-user enforcement on all routes
- [ ] Verify sellerApplication defaults to null for new users (not automatically 'pending')

### Testing Milestones
- [ ] Signup flow end-to-end test (no role field accepted, defaults to buyer)
- [ ] Login sets HttpOnly cookie, survives page reload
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
- [ ] Private file storage reference implemented (fileId, not raw path/URL)
- [ ] Product status defaults and moderation flow verified

---

## Phase 4: Cart, Orders & Payments (Weeks 7-8)
**Goal**: Implement purchase flow, cart management, and payment integration with multi-vendor order items.

### Frontend Tasks
- [ ] Cart management UI (add/remove items, quantity adjustments)
- [ ] Cart page with subtotal, `total = subtotal`, and platform commission shown as seller-share deduction (10%; never added to buyer total)
- [ ] Purchase flow: "Buy Now" button on product detail
- [ ] Order confirmation page
- [ ] User's order history page (buyer dashboard)
- [ ] Order detail page with status indicator
- [ ] Spinner/loading during purchase processing
- [ ] Download link access for purchased digital products

### Backend Tasks
- [ ] Implement Cart Mongoose structure (within request flow, not separate collection; `orders` collection with `type: 'cart'` and `status: 'draft'`)
- [ ] Create cart endpoints (`POST /api/cart`, `GET /api/cart`, `DELETE /api/cart/:itemId`)
- [ ] Implement order creation from cart (`POST /api/orders`)
- [ ] Order items stored in `orders.items` array with product references, price snapshots, sellerId per item
- [ ] Implement platform commission (10% of subtotal) tracking
- [ ] Implement payment integration (Stripe or SSLCommerz)
- [ ] Implement webhook endpoint for payment provider
- [ ] Implement payment verification logic (backend verified, never trust client)
- [ ] Implement payment success/failure/cancelled handling

### Database Tasks
- [ ] Add `items` array to orders model ([{ productId, productTitle, price, quantity, sellerId, commission, sellerEarning }])
- [ ] Add `subtotal`, `platformCommission`, `total`, `paymentAmount` fields to orders model
- [ ] Add `paymentAmount` field (= `total` = `subtotal`, not subtotal + commission)
- [ ] Add `type: enum ['cart', 'normal']` to orders model (`'cart'` = active cart, `'normal'` = completed order)
- [ ] Add `isActiveCart: boolean` default: false (one active cart per buyer)
- [ ] Add `status: enum ['draft', 'pending', 'paid', 'failed', 'refunded']` default: 'draft' to orders model
- [ ] Add largest-remainder commission allocation utility (deterministic tie-breaker: lower item index) so Σ(item.commission) = order.platformCommission and Σ(item.sellerEarning) + order.platformCommission = subtotal
- [ ] Update payment status enum: `['pending', 'verified', 'failed', 'cancelled', 'refunded']`
- [ ] Create compound indexes for buyer/seller order history with item seller references

### Testing Milestones
- [ ] Cart: add/remove items, subtotal updates correctly; `platformCommission: 0`, `total = subtotal` (commission calculated only at checkout)
- [ ] Purchase creates order with 'pending' status and items array with per-item sellerId, price snapshots, and largest-remainder commission/sellerEarning allocations
- [ ] Payment webhook verifies payment via provider's official signature/IPN mechanism and updates order status, paymentVerified, paymentAmount = subtotal; commissionAmount recorded once
- [ ] Order history shows user's orders with correct items (price snapshots, sellerId per item)
- [ ] Payment failure handled gracefully (payments.status 'failed', order remains in current state, user notified, no download)
- [ ] Cancelled payments handled (payments.status 'cancelled', order remains in current state, cart preserved)
- [ ] Download link accessible only after verified payment (paymentVerified: true, order status 'paid')
- [ ] Multi-vendor order: items with different sellerIds handled correctly
- [ ] Platform commission = Math.floor(subtotal × 0.10) calculated on subtotal only; buyer total = subtotal
- [ ] Webhook idempotency: duplicate provider events do not create duplicate payments, earnings, or commission
- [ ] Admin-only refund endpoint updates order/payment to 'refunded'

### Deployment Milestones
- [ ] Stripe test mode or SSLCommerz sandbox configured
- [ ] End-to-end purchase flow works (cart → order → payment → download)
- [ ] Commission (10%) tracked correctly in orders and payments
- [ ] Payment amount = subtotal (not subtotal + commission)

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
- [ ] Build recommendation engine Express middleware:
  - Uses product metadata (category, price range, tags)
  - Uses review data (high-rated products)
  - Uses order history (similar buyers bought similar products)
- [ ] Implement `/api/products/recommendations` endpoint
- [ ] Implement review moderation endpoints (`GET /api/admin/reviews`, `POST /api/admin/reviews/:reviewId/moderate` with `moderationStatus: 'approved'|'rejected'` and optional `moderationReason`)
- [ ] Implement AI provider configuration through environment variables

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
- [ ] Recent activity feed

### Backend Tasks (Seller Dashboard Stats)
- [ ] Aggregation filtered by seller's own products/orders (filtered by sellerId from order items)
- [ ] Metrics: total sales (count of items where sellerId matches), total revenue (sum of item.sellerEarning), totalCommission (sum of item.commission / platform share deducted from seller's subtotals)
- [ ] Top products by sales (own products only)
- [ ] Pending vs paid order counts
- [ ] Recent payout estimates

### Backend Tasks (Buyer Dashboard Stats)
- [ ] Aggregation filtered by buyer's own activity (filtered by buyerId)
- [ ] Metrics: total spent (cents), total orders count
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
| Phase 1 | Next.js + Tailwind working; Better Auth signup/login with cookie (scrypt default, top-level `modelName` mappings, 6 app collections); 6 Mongoose schemas in MongoDB; product status default `'pending'` |
| Phase 2 | Auth survives page reloads, role verification from DB (not client), blocked-user enforcement, seller application flow, `sellerApplication: null` default (not `'pending'`) |
| Phase 3 | Product listing with search/filter/sort/paginate, `status` and `isActive` filtering, product creation defaults to `status: 'pending'`, seller application null default verified, re-approval on important product edits |
| Phase 4 | Cart (`type: 'cart'`, `status: 'draft'`) total = subtotal and `platformCommission: 0` until checkout; order creation creates items array (price snapshots, sellerId per item, largest-remainder commission/sellerEarning allocations); provider webhook verifies signature/IPN idempotently; paymentAmount = total = subtotal; commission recorded once; download after verified purchase; multi-vendor items handled; failed/cancelled payment behavior consistent; admin-only refunds |
| Phase 5 | Reviews require verified purchase (paid + paymentVerified order with matching product item), duplicate prevention, `moderationStatus` moderation (public approved only), recommendations return products, `isVerifiedPurchase` defaults to false and is computed at read time, wishlist/favorites works |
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