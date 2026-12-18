# REQUIREMENT CHECKLIST – PixelMart

## Mandatory Requirements

### Authentication & Authorization
- [ ] Three roles: Admin, Seller, Buyer (role NOT selectable during registration; all new users default to 'buyer')
- [ ] Better Auth with MongoDB Adapter implemented
- [ ] JWT authentication with HttpOnly cookie (survives page reloads via re-verification on each request)
- [ ] Role-Based Access Control (RBAC) for all endpoints
- [ ] Never trust client-provided roles or user IDs (all roles/IDs verified from MongoDB database)
- [ ] All ownership checks happen on the server (extract user from JWT, query DB, confirm, 403 if unauthorized)
- [ ] Authentication middleware verifies JWT from cookie on every request
- [ ] Role verification middleware checks user role from database (not from JWT payload or client claim)

### Product Marketplace
- [ ] Six primary MongoDB collections (Users, Products, Orders, Payments, Reviews, Categories)
- [ ] Product listing with search functionality
- [ ] Product filtering by category, price range, tags, file type, product status, isActive
- [ ] Product sorting (price, rating, newest, download count)
- [ ] Product pagination (page + limit + meta with total/totalPages)
- [ ] Product creation by sellers only (seller must have `sellerApplication: 'approved'`; new products default `status: 'pending'`)
- [ ] Product update by owner only
- [ ] Digital product file storage (private storage; `fileId` reference, never expose file paths/URLs to client)
- [ ] Product detail page with full information (including status, isActive, fileType, discountPrice, tags, preview images)
- [ ] Seller applications with Pending, Approved, Rejected status (stored in `users.sellerApplication`; defaults to `null`, not automatically 'pending')
- [ ] Never allow users to select their role during registration (role defaults to 'buyer', seller via application flow only)
- [ ] Product status: `pending` (default) → `approved` → `rejected`/`archived`. One consistent moderation model.
- [ ] `isVerifiedPurchase` must NOT default to true; default to false, verified via order lookup at read time
- [ ] Public product queries must require BOTH `status: 'approved'` AND `isActive: true`

### Purchase & Payment System
- [ ] Order creation by buyers (from cart, with items array, price snapshots, sellerId per item, subtotal, platformCommission = Math.floor(subtotal × 0.10), total = subtotal, paymentAmount = total)
- [ ] Order status tracking (draft, pending, paid, failed, refunded); payment status tracking includes pending, verified, failed, cancelled, refunded
- [ ] Payment integration (Stripe or SSLCommerz)
- [ ] Backend verification of payments (never trust client-provided payment status)
- [ ] Payment webhook/verification endpoint for server-side verification (idempotent by provider transaction/event ID; official provider signature/IPN verification — Stripe `Stripe-Signature` header or SSLCommerz IPN validation; validates provider transaction IDs)
- [ ] Order status updates based on payment verification
- [ ] Refund functionality (admin only)
- [ ] Platform 10% commission tracked on every order (`orders.platformCommission`, `payments.commissionAmount`)
- [ ] Seller receives 90% of subtotal as sellerNetEarning; platform keeps 10%
- [ ] Payment amount = `total` = `subtotal` (not subtotal with commission). Commission calculated on subtotal.
- [ ] Order items contain per-item: productId, sellerId, productTitle snapshot, price snapshot, quantity, commission, sellerEarning
- [ ] An order may contain products from multiple sellers (items[i].sellerId differs); no top-level `orders.sellerId`
- [ ] Seller earnings allocated per-order-item via largest-remainder method: `sellerEarning = item subtotal − item.commission`, reconciling Σ(item.commission) = order.platformCommission and Σ(item.sellerEarning) + order.platformCommission = subtotal
- [ ] Duplicate payment webhook processing cannot create duplicate earnings or commission; commissionAmount recorded exactly once
- [ ] Admin-only refund updates order and payment status to 'refunded'

### Reviews & Moderation
- [ ] Product reviews created only by buyers with a verified purchase (paid order with `paymentVerified: true`, `status: 'paid'`, matching `buyerId`, and `items.$elemMatch: { productId }`)
- [ ] Duplicate review prevention via unique compound index on `productId + buyerId`
- [ ] `isVerifiedPurchase` defaults to `false` and is computed at read time from paid order records (never trusted from client)
- [ ] Only review moderation field is `moderationStatus: enum ['pending', 'approved', 'rejected']` (default `'pending'`); no boolean moderation field
- [ ] Public product review listings return only `moderationStatus: 'approved'` reviews
- [ ] Admin review moderation queue/endpoint (`GET /api/admin/reviews`, `POST /api/admin/reviews/:reviewId/moderate`) can approve/reject reviews with optional `moderationReason`
- [ ] Review authors can update/delete their own reviews; admin can delete reviews

### Dashboard & Statistics
- [ ] Admin dashboard statistics using MongoDB aggregation (pipeline across all 6 collections)
- [ ] Aggregation pipeline across all 6 collections (not client-side looping)
- [ ] Total users, sellers, buyers count
- [ ] Total products, orders count
- [ ] Total revenue calculation (cents)
- [ ] Total platform commission earned (cents, 10% of revenue)
- [ ] Recent orders count (last 30 days)
- [ ] Top products by sales ranking
- [ ] Dashboard accessible only to admin role
- [ ] Seller dashboard stats showing own data only (filtered by sellerId from order items)
- [ ] Buyer dashboard stats showing own activity only (filtered by buyerId)
- [ ] Seller earnings: totalSales (item count), totalRevenue (sum of item.sellerEarning), totalCommission (sum of item.commission / platform share from seller's items)

### AI-Powered Product Recommendations
- [ ] AI recommendations through Express backend
- [ ] AI provider configuration through environment variables (OPENAI_API_KEY, etc.)
- [ ] Product context supplied to the model (category, price range, tags, order history, ratings)
- [ ] Recommendation response format (array with id, title, price, fileType, reason)
- [ ] Loading and error handling (503 if AI provider down, fallback to trending products)
- [ ] Safe handling of AI-generated output (validate/sanitize before returning to client)
- [ ] Recommendations based on category/purchase history/review data

### Frontend Features
- [ ] Next.js App Router with TypeScript
- [ ] Tailwind CSS styling
- [ ] shadcn/ui component library
- [ ] Framer Motion animations
- [ ] Protected routes (authentication required, Better Auth JWT cookie)
- [ ] Role-based UI (different UI for different roles: buyer, seller pending, seller approved, admin)
- [ ] Search and filter UI components (category, price range, tags, file type, product status, isActive)
- [ ] Pagination UI component
- [ ] Product detail page
- [ ] User order history page
- [ ] Login and registration pages (role NOT selectable in registration form)
- [ ] User profile page
- [ ] Dashboard pages (buyer dashboard, seller dashboard if approved, admin dashboard)
- [ ] Cart UI (add/remove items, subtotal, total = subtotal; platform commission shown as seller-share deduction, never added to buyer total)
- [ ] Download previously purchased digital products (authenticated, verified purchase, signed time-limited URLs)
- [ ] Product status badge (pending/approved/rejected/archived) in UI

### Security Requirements
- [ ] Never expose API secrets or database credentials
- [ ] Never trust client-provided roles or user IDs (always verify from database)
- [ ] All ownership checks on server (never trust client-provided IDs)
- [ ] Input validation using Zod
- [ ] Helmet.js security headers
- [ ] Rate limiting on auth and payment endpoints
- [ ] CSP via Next.js middleware
- [ ] HttpOnly JWT cookies (no localStorage - survives page reloads)
- [ ] Digital product files use private storage (`fileId` reference, signed download URLs)
- [ ] Do not implement email verification (explicitly excluded per requirements)
- [ ] Do not implement forgot password (explicitly excluded per requirements)
- [ ] Blocked-user enforcement (isBlocked check on every request, 401 if blocked)
- [ ] CSRF protection (HttpOnly cookies + SameSite attribute, CORS configured)
- [ ] Product edits may require re-approval (status → 'pending', admin re-approve)

### Technical Requirements
- [ ] Express.js with JavaScript ES Modules
- [ ] MongoDB with Mongoose ODM
- [ ] Modular architecture (separate folders for routes, models, middleware)
- [ ] Text search index on product title/description/tags
- [ ] Compound indexes for query performance (across all 6 collections)
- [ ] Unique indexes where required (email, providerPaymentId, product+user reviews, category slug/name)
- [ ] Response meta pagination (page, limit, total, totalPages)
- [ ] Consistent error response format (success, error, code)

---

## Challenge Requirements

### Authentication Challenges
- [ ] Authentication survives page reloads (JWT in HttpOnly cookie, re-verified on each request against DB)
- [ ] Role middleware works across all routes (verified from DB, not client-provided)
- [ ] Never trust client-provided roles (always from database)
- [ ] Blocked-user enforcement (isBlocked check prevents access for blocked accounts)
- [ ] Seller application flow (pending → approved/rejected by admin, role changes accordingly)
- [ ] sellerApplication: null default; only 'pending' after explicit application submission

### Product Challenges
- [ ] Search, filtering, sorting and pagination work together synergistically (all filters compound correctly)
- [ ] Text search returns relevant results (title, description, tags)
- [ ] Price range filtering works correctly (minPrice/maxPrice, discountPrice)
- [ ] Sorting maintains pagination state (sortBy + sortOrder + page stay in sync)
- [ ] Category filtering compounds with price search and tag filter
- [ ] File type filtering works (enum filter on fileType)
- [ ] Product status filtering works (pending/approved/rejected/archived AND isActive)
- [ ] `isVerifiedPurchase` defaults to false, verified via order lookup (not assumed)
- [ ] Category filtering compounds with price search and tag filter

### Payment Challenges
- [ ] Payment verification is backend-only (client cannot fake payment status)
- [ ] Webhook endpoint validates provider's official signature/IPN mechanism (Stripe `Stripe-Signature` header with raw body + webhook secret; SSLCommerz IPN validation via official API/store credentials); no generic body signature field
- [ ] Payment idempotency (same verified provider event/transaction repeated multiple times has no additional effect; partial unique index on `providerPaymentId`; unique event handling)
- [ ] Provider transaction IDs validated against initialized payment/order (provider, amount, currency)
- [ ] Test mode (Stripe) or sandbox (SSLCommerz) configured
- [ ] Failed payments handled gracefully (payments.status 'failed', order remains current state, user notified, no download)
- [ ] Cancelled payments handled (payments.status 'cancelled', order remains current state, cart preserved)
- [ ] Platform 10% commission tracked and verified on every transaction (`orders.platformCommission`, `payments.commissionAmount` recorded once)
- [ ] Payment amount = total = subtotal (not subtotal with commission)
- [ ] Commission = Math.floor(subtotal × 0.10) on subtotal only; no duplicate earnings/commission on repeated webhooks

### AI Recommendations Challenges
- [ ] Recommendations are not just random (based on category, purchase history, review data)
- [ ] Uses purchase history and review data (from orders and reviews collections)
- [ ] Category-aware recommendations (model receives category context via env vars)
- [ ] Performance acceptable (< 500ms for recommendations endpoint)
- [ ] AI provider fallback when unavailable (return trending/popular products instead of error)
- [ ] Safe handling of AI-generated output (no prompt injection, sanitized output)

### Dashboard Challenges
- [ ] MongoDB aggregation pipeline (not client-side looping) for all three dashboard types
- [ ] Aggregation performs well on production data volume (< 500ms)
- [ ] Stats update in near real-time (aggregation on each request, or ISR with short revalidate)
- [ ] All six collections contribute to aggregation (as appropriate for each dashboard type)
- [ ] Seller dashboard shows only own data (filtered by sellerId from order items)
- [ ] Buyer dashboard shows only own activity (filtered by buyerId)
- [ ] Admin dashboard shows aggregate data across all users/sellers/products
- [ ] Product status and isActive filtering in product listings

### Security Challenges
- [ ] Ownership checks prevent unauthorized actions (403 for unauthorized, not 404 to hide existence)
- [ ] XSS prevention (no JWT in localStorage, HttpOnly cookie only)
- [ ] CSRF protection (HttpOnly cookies + SameSite attribute, CORS config)
- [ ] No email verification or forgot password implemented (as explicitly required - excluded)
- [ ] API secrets not exposed in frontend code or environment (never in client bundle, never in .git)
- [ ] Blocked user cannot access any API endpoint (401 with "Account blocked" message)
- [ ] Role impersonation prevented (role verified from DB on every request, not from JWT claim alone)
- [ ] Seller cannot process refunds (admin-only)
- [ ] Product status moderation: admin approves/rejects/archives products

---

## Optional Requirements (Consider for Future)

### Possible Enhancements
- [ ] Multi-currency support (orders/payments store `currency`; no USD assumption — single currency per order/payment)
- [ ] Subscription/digital membership products
- [ ] Affiliate program for sellers
- [ ] Advanced analytics (cohort analysis, conversion funnels)
- [ ] Multi-language support (i18n)
- [ ] Product variants (size, color, etc. - beyond digital product scope)
- [ ] Bulk discount functionality
- [ ] Vercel Blob public + private storage features
- [ ] AI image generation for product thumbnails
- [ ] Webhook retry mechanism for payment provider
- [ ] API versioning (v1 current, v2 possible future)
- [ ] OpenAPI/Swagger documentation generation
- [ ] CI/CD pipeline integration
- [ ] Automated deployment on git push
- [ ] Environment-specific configuration (dev/staging/prod)
- [ ] Custom domain with HTTPS
- [ ] CDN setup for static assets
- [ ] Automated backups of MongoDB
- [ ] Staging environment separate from production
- [ ] Feature flag system for gradual rollouts

### Definitely NOT Part of This Assignment
- [ ] Email verification flow (explicitly excluded per requirements)
- [ ] Forgot password reset flow (explicitly excluded per requirements)
- [ ] A 7th MongoDB collection (wishlist fitted within users.favorites, cart within orders.items)
- [ ] Client-selectable user roles during registration (explicitly prohibited)
- [ ] Client-provided roles trusted in any endpoint
- [ ] Frontend-only authentication (must survive page reloads via backend verification)
- [ ] `isApproved: true` default product status (use status: pending default)
- [ ] Single `orders.sellerId` for whole order (items have individual sellerId)
- [ ] Cart in a separate collection (draft orders within orders collection)
- [ ] Client-marking payments as verified (backend webhook only)

---