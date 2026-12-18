# REQUIREMENT CHECKLIST – PixelMart

> Status note: Every `[ ]` item below remains unchecked. Phase 1 infrastructure setup is not a marketplace feature; no assignment requirement is marked complete until it is genuinely implemented and tested.

## Mandatory Requirements

### Authentication & Authorization
- [ ] Three roles: Admin, Seller, Buyer (role NOT selectable during registration; all new users default to 'buyer')
- [ ] Better Auth with MongoDB Adapter implemented
- [ ] Better Auth database-backed session authentication with HttpOnly cookie (supported default adapter behavior, sessions persisted in `sessions`, verified against DB on each request; survives page reloads; no stateless JWT)
- [ ] Role-Based Access Control (RBAC) for all endpoints
- [ ] Never trust client-provided roles or user IDs (all roles/IDs verified from MongoDB database)
- [ ] All ownership checks happen on the server (extract user from verified Better Auth session, query DB, confirm, 403 if unauthorized)
- [ ] Authentication middleware verifies the Better Auth session from cookie against the database on every request
- [ ] Role verification middleware checks user role from database (not from session claims or client claim)

### Product Marketplace
- [ ] Six primary MongoDB collections (Users, Products, Orders, Payments, Reviews, Categories)
- [ ] Product listing with search functionality
- [ ] Product filtering by category, price range, tags, file type, product status, isActive
- [ ] Product sorting (price, rating, newest, download count)
- [ ] Product pagination (page + limit + meta with total/totalPages)
- [ ] Product creation by sellers only (seller must have `sellerApplication: 'approved'`; new products default `status: 'pending'`)
- [ ] Product update by owner only
- [ ] Digital product file storage in a private AWS S3 bucket (`fileId` holds the S3 object key; never expose file paths, object keys, or permanent/public URLs to client; short-lived presigned URLs only after server-side verified purchase/ownership check)
- [ ] Product detail page with full information (including status, isActive, fileType, discountPrice, tags, preview images)
- [ ] Seller applications with Pending, Approved, Rejected status (stored in `users.sellerApplication`; defaults to `null`, not automatically 'pending')
- [ ] Never allow users to select their role during registration (role defaults to 'buyer', seller via application flow only)
- [ ] Product status: `pending` (default) → `approved` → `rejected`/`archived`. One consistent moderation model.
- [ ] `isVerifiedPurchase` must NOT default to true; default to false, verified via order lookup at read time
- [ ] Public product queries must require BOTH `status: 'approved'` AND `isActive: true`

### Purchase & Payment System
- [ ] Order creation by buyers (from cart, with items array, price snapshots, sellerId per item, subtotal, platformCommission = Math.floor(subtotal × 0.10), total = subtotal, paymentAmount = total; amounts in BDT poisha)
- [ ] Order status tracking (draft, pending, paid, failed, refunded); payment status tracking includes pending, verified, failed, cancelled, expired, unattempted, refunded
- [ ] Payment integration finalized as SSLCOMMERZ Hosted Payment Page (currency BDT; sandbox first during development, production/live later)
- [ ] SSLCOMMERZ Session API integration server-side (`/gwprocess/v4/api.php`) with `store_id`/`store_passwd` from server environment variables, unique `tran_id`, decimal BDT `total_amount`, `currency=BDT`, mandatory product/customer fields, and redirect to `GatewayPageURL`
- [ ] Success, Fail and Cancel callback URLs configured (`/api/payments/callback/success`, `/api/payments/callback/fail`, `/api/payments/callback/cancel`; untrusted browser redirects, never payment confirmation)
- [ ] IPN endpoint implemented (`POST /api/payments/ipn`, `ipn_url`) with server-side Order Validation API lookup (`/validator/api/validationserverAPI.php` with `val_id`, `store_id`, `store_passwd`, `format=json`)
- [ ] Transaction validation using SSLCOMMERZ Order Validation API: require `status` `VALID`/`VALIDATED` (reject `INVALID_TRANSACTION`), validate `tran_id`, exact amount in BDT/poisha, `currency`/`currency_type = BDT`, and `val_id`
- [ ] Never trust frontend callback parameters as payment confirmation; payment confirmation only from validated IPN/callback reconciliation with Order Validation API
- [ ] Handle `VALID` (verified/paid after validation), `FAILED`, `CANCELLED`, `EXPIRED`, and `UNATTEMPTED` appropriately: non-success statuses update payment attempt only, order stays pending/no download, retry allowed; paid orders never downgraded
- [ ] Handle validated `risk_level = 1` by setting `deliveryHold: true` and holding digital delivery until admin additional verification releases hold (`POST /api/admin/orders/:id/release-hold`); `risk_level = 0` safe
- [ ] All SSLCOMMERZ credentials in server environment variables (`SSLCOMMERZ_ENV`, `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SERVER_PUBLIC_URL`); sandbox credentials used in development; no secrets committed
- [ ] Backend verification of payments (never trust client-provided payment status)
- [ ] Payment idempotency: duplicate IPN/callback processing cannot create duplicate payments, seller earnings, or commission; unique `tranId` and partial unique validated providerPaymentId (`val_id`)
- [ ] Order status updates based on payment verification
- [ ] Refund functionality (admin only)
- [ ] Platform 10% commission tracked on every order (`orders.platformCommission`, `payments.commissionAmount`)
- [ ] Seller receives 90% of subtotal as sellerNetEarning; platform keeps 10%
- [ ] Payment amount = `total` = `subtotal` (not subtotal with commission). Commission calculated on subtotal.
- [ ] Order items contain per-item: productId, sellerId, productTitle snapshot, price snapshot, quantity, commission, sellerEarning
- [ ] An order may contain products from multiple sellers (items[i].sellerId differs); no top-level `orders.sellerId`
- [ ] Seller earnings allocated per-order-item via largest-remainder method: `sellerEarning = item subtotal − item.commission`, reconciling Σ(item.commission) = order.platformCommission and Σ(item.sellerEarning) + order.platformCommission = subtotal
- [ ] Duplicate payment IPN/callback processing cannot create duplicate earnings or commission; commissionAmount recorded exactly once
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
- [ ] Total revenue calculation (poisha)
- [ ] Total platform commission earned (poisha, 10% of revenue)
- [ ] Recent orders count (last 30 days)
- [ ] Top products by sales ranking
- [ ] Dashboard accessible only to admin role
- [ ] Seller dashboard stats showing own data only (filtered by sellerId from order items)
- [ ] Buyer dashboard stats showing own activity only (filtered by buyerId)
- [ ] Seller earnings: totalSales (item count), totalRevenue (sum of item.sellerEarning), totalCommission (sum of item.commission / platform share from seller's items)

### AI-Powered Product Recommendations
- [ ] AI recommendations through Express backend (OpenAI API, backend-only; all AI requests made server-side)
- [ ] AI provider configuration through server-only environment variables (`OPENAI_API_KEY`, configurable `OPENAI_MODEL`); key never exposed to frontend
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
- [ ] Protected routes (authentication required, Better Auth database-backed session cookie)
- [ ] Role-based UI (different UI for different roles: buyer, seller pending, seller approved, admin)
- [ ] Search and filter UI components (category, price range, tags, file type, product status, isActive)
- [ ] Pagination UI component
- [ ] Product detail page
- [ ] User order history page
- [ ] Login and registration pages (role NOT selectable in registration form)
- [ ] User profile page
- [ ] Dashboard pages (buyer dashboard, seller dashboard if approved, admin dashboard)
- [ ] Cart UI within the one-page Checkout experience (add/remove items, subtotal, total = subtotal; platform commission shown as seller-share deduction, never added to buyer total)
- [ ] One-page Checkout combining cart review, server-derived order summary, and SSLCOMMERZ payment initiation in one page
- [ ] Download previously purchased digital products (authenticated, verified purchase/ownership, not on delivery hold, short-lived AWS S3 presigned URLs)
- [ ] Product status badge (pending/approved/rejected/archived) in UI

### Security Requirements
- [ ] Never expose API secrets or database credentials
- [ ] Never trust client-provided roles or user IDs (always verify from database)
- [ ] All ownership checks on server (never trust client-provided IDs)
- [ ] Input validation using Zod
- [ ] Helmet.js security headers
- [ ] Rate limiting on auth and payment endpoints
- [ ] CSP via Next.js middleware
- [ ] HttpOnly Better Auth session cookies (database-backed sessions; no session token in localStorage - survives page reloads)
- [ ] Digital product files use private AWS S3 storage (`fileId` = S3 object key; no public access; short-lived presigned URLs generated server-side only after verified purchase/ownership check)
- [ ] Digital delivery blocked while `orders.deliveryHold: true` (SSLCOMMERZ risk_level=1) until admin verification release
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
- [ ] Unique indexes where required (email, `payments.tranId`, validated `providerPaymentId`, product+user reviews, category slug/name)
- [ ] Response meta pagination (page, limit, total, totalPages)
- [ ] Consistent error response format (success, error, code)

---

## Challenge Requirements

### Authentication Challenges
- [ ] Authentication survives page reloads (Better Auth database-backed session referenced by HttpOnly cookie, verified against DB on each request)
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
- [ ] SSLCOMMERZ Hosted Payment Page integration uses server-side Session API (`/gwprocess/v4/api.php`), server-generated unique `tran_id`, BDT currency, and server-only sandbox credentials during development
- [ ] Success/Fail/Cancel callback URLs implemented as server endpoints; callback parameters are never trusted as payment confirmation
- [ ] IPN endpoint implemented (`/api/payments/ipn`) and validates every successful transaction via SSLCOMMERZ Order Validation API (`/validator/api/validationserverAPI.php`), requiring `status` `VALID`/`VALIDATED` and rejecting `INVALID_TRANSACTION`
- [ ] Order Validation API validation confirms `tran_id`, exact amount in BDT (poisha-exact), `currency`/`currency_type = BDT`, and `val_id` before marking payment verified
- [ ] Payment idempotency (duplicate/concurrent IPN/callback has no additional effect; unique `tranId`, partial unique `providerPaymentId`/`val_id`, no duplicate earnings/commission)
- [ ] Status handling verified for `VALID`, `FAILED`, `CANCELLED`, `EXPIRED`, `UNATTEMPTED`: non-success attempts update payment status only, order remains pending with retry, no delivery, paid orders never downgraded
- [ ] `risk_level = 1` from validated Order Validation API response sets `deliveryHold: true` and blocks digital downloads until admin additional verification releases hold; `risk_level = 0` allows delivery
- [ ] Sandbox environment configured and tested during development; production/live credentials and endpoints switched later via environment variables only (no secrets committed)
- [ ] Failed payments handled gracefully (payments.status 'failed', order remains pending, user notified, no download)
- [ ] Cancelled payments handled (payments.status 'cancelled', order remains pending, cart preserved, no download)
- [ ] Expired payments handled (payments.status 'expired', order remains pending, retry with new payment attempt)
- [ ] Unattempted payments handled (payments.status 'unattempted', order remains pending, no download)
- [ ] Platform 10% commission tracked and verified on every transaction (`orders.platformCommission`, `payments.commissionAmount` recorded once)
- [ ] Payment amount = total = subtotal (not subtotal with commission)
- [ ] Commission = Math.floor(subtotal × 0.10) on subtotal only; no duplicate earnings/commission on repeated IPNs/callbacks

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
- [ ] XSS prevention (no session token in localStorage, HttpOnly cookie only)
- [ ] CSRF protection (HttpOnly cookies + SameSite attribute, CORS config)
- [ ] No email verification or forgot password implemented (as explicitly required - excluded)
- [ ] API secrets not exposed in frontend code or environment (never in client bundle, never in .git)
- [ ] Blocked user cannot access any API endpoint (401 with "Account blocked" message)
- [ ] Role impersonation prevented (role verified from DB on every request, not from session claims alone)
- [ ] Seller cannot process refunds (admin-only)
- [ ] Product status moderation: admin approves/rejects/archives products

---

## Optional Requirements (Consider for Future)

### Possible Enhancements
- [ ] Multi-currency support beyond the fixed BDT currency (current design is BDT only with amounts stored as integer poisha)
- [ ] Subscription/digital membership products
- [ ] Affiliate program for sellers
- [ ] Advanced analytics (cohort analysis, conversion funnels)
- [ ] Multi-language support (i18n)
- [ ] Product variants (size, color, etc. - beyond digital product scope)
- [ ] Bulk discount functionality
- [ ] Private AWS S3 digital product storage enhancements (multipart uploads, lifecycle policies, signed URL audit logging)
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
- [ ] Client-marking payments as verified (backend IPN + SSLCOMMERZ Order Validation API only; browser callbacks untrusted)

---