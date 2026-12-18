# PixelMart – Digital Product Marketplace

## Overall Architecture

PixelMart is a full-stack digital product marketplace built with a **separation of concerns** architecture, consisting of:

### Frontend (Next.js App Router)
- **Framework**: Next.js 14+ with App Router
- **Language**: TypeScript
- **Styling**: Tailwind CSS with shadcn/ui component library
- **Animations**: Framer Motion for smooth UI interactions
- **Rendering**: Server Components by default, Client Components for interactive UI
- **State Management**: React Query for server state, SWR for data fetching
- **Routing**: Next.js App Router with middleware for authentication

### Backend (Express.js)
- **Runtime**: Node.js with ES Modules
- **Framework**: Express.js with modular architecture
- **Database**: MongoDB with Mongoose ODM
- **Authentication**: Better Auth with MongoDB adapter
- **API**: RESTful endpoints with consistent error handling
- **AI**: Express backend AI-powered product recommendations

### Key Architectural Decisions

| Decision | Rationale |
|----------|-----------|
| **Exactly three roles** (Admin, Seller, Buyer) | Simpler RBAC, clearer permission boundaries, meets requirement exactly |
| **Role NOT selectable during registration** | All new users default to `role: 'buyer'`; seller role achieved only through approved application flow |
| **JWT in HttpOnly cookie** (not localStorage) | Survives page reloads (re-verified on each request), prevents XSS theft |
| **Never trust client-provided roles or user IDs** | Security fundamental - all roles/IDs verified from MongoDB database |
| **Digital product files use private storage** | Prevents unauthorized file access, protects intellectual property |
| **Payments verified by backend only** | Critical: client cannot fake payment status, webhook/API verified |
| **Dashboard statistics use MongoDB aggregation** | Efficient server-side computation across all 6 application collections |
| **Search, filtering, sorting and pagination work together** | Synergistic indexing, compound queries, unified response meta |
| **Authentication must survive page reloads** | JWT stored in HttpOnly cookie, re-verified on each request from DB |
| **All ownership checks happen on server** | Extract user from JWT, query DB to confirm ownership, return 403 if unauthorized |
| **Do not implement email verification or forgot password** | Explicitly prohibited in requirements |
| **Never expose API secrets or database credentials** | Never in frontend code, environment variables, or client responses |
| **Refunds are Admin-only** | Never seller-controlled; admin processes refunds via payment verification |
| **Sellers cannot approve products, seller applications, block users, or issue refunds** | These are exclusively Admin functions |
| **Products default to 'pending' status, never 'approved'** | Newly submitted products must have Pending status. Public queries require approved+active. |
| **Product status: pending/approved/rejected/archived** | One consistent moderation status design across all documents |
| **`isVerifiedPurchase` must NOT default to true** | Must default to false; verified via order lookup |
| **Multi-vendor orders: no single orders.sellerId** | Each order item contains its own sellerId. Order may contain products from multiple sellers. |
| **Cart: draft orders within orders collection** | No 7th collection; `type: 'cart'` + `status: 'draft'`; one active cart per buyer |
| **Payment formula: consistent across all documents** | `subtotal`, `Math.floor(subtotal × 0.10)` commission, seller 90%, buyer `total = subtotal`, `paymentAmount = subtotal` (commission deducted from seller share, never added to buyer total) |
| **Product fileId references storage identifier, not raw URL/path** | Private storage; signed download URLs for access |
| **Product edits requiring re-approval** | Important product edits (price, fileType) require status → 'pending' then admin re-approval |

---

## Frontend-Backend Communication

### API Pattern
- All API calls go through `/api/*` routes in Next.js
- Next.js App Router proxies requests to the Express backend
- **API Base**: `/api/` prefix for all routes
- **Error Standardization**: All errors return `{ success: false, error: "message" }`

### Request Flow
1. Client makes request to Next.js route (`/api/products`, `/api/auth/login`, etc.)
2. Next.js forwards request to Express backend (same origin, development) or direct production call
3. Express validates authentication (JWT from HttpOnly cookie via Better Auth middleware)
4. Express validates request body/query parameters (Zod validation)
5. Express queries MongoDB via Mongoose
6. Express returns JSON response
7. Next.js renders response or redirects as needed

### Response Structure
```json
{
  "success": true,
  "data": { ... },
  "meta": {
    "page": 1,
    "limit": 10,
    "total": 50,
    "totalPages": 5
  }
}
```

### Never Allow User-Specified Role During Registration
- Registration endpoint does NOT accept a `role` field from the client
- All new users default to `role: 'buyer'` during sign-up
- Role assignment happens later through onboarding flow:
  - Buyer: immediate access upon login
  - Seller: must submit seller application (Pending → Approved/Rejected by admin)
  - Until approved, seller cannot create products or access seller endpoints
  - Admin: created via admin onboarding only, not public registration

---

## Authentication Flow

### Authentication Provider: Better Auth
- **Library**: `better-auth` with `mongodb-adapter`
- **Adapter**: MongoDB store for sessions and users (configuration-dependent)
- **JWT**: Signed tokens for stateless authentication
- **Session Management**: Cookie-based sessions with HttpOnly flag

### Better Auth MongoDB Adapter Collections (Configuration-Dependent)
Better Auth requires these collections, but the `user` collection may map to the application `users` collection via `modelName: "users"`, avoiding double-counting:

| Better Auth Collection | Description | Relation to Application Collections |
|----------------------|-------------|-----------------------------------|
| `user` | Core Better Auth user data | **Maps to application `users` collection via `modelName: "users"`**. Not counted separately. |
| `session` | Session tokens and expiry data | Separate `sessions` collection via top-level `session.modelName: "sessions"` |
| `account` | OAuth/provider linked accounts + credential password | Separate `accounts` collection via top-level `account.modelName: "accounts"` |
| `verification` | Email/phone verification codes | Separate collection (not implemented per requirements) |

**Important**: The assignment requires "exactly six primary MongoDB collections" for application data. Better Auth's MongoDB adapter internally manages collections, but with `modelName: "users"` configuration, Better Auth's `user` collection maps to the application `users` collection. The "exactly six" refers to the application's core collections: `users`, `products`, `orders`, `payments`, `reviews`, `categories`.

**Recommended Configuration (official Better Auth form)**:
```typescript
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { MongoClient } from "mongodb";

const client = new MongoClient(process.env.MONGODB_URI);
const db = client.db();

export const auth = betterAuth({
  // Model names are top-level Better Auth blocks — NOT mongodbAdapter() options
  user:    { modelName: "users" },
  session: { modelName: "sessions" },
  account: { modelName: "accounts" },
  emailAndPassword: { enabled: true },
  database: mongodbAdapter(db),
});
```

**Verified Better Auth facts:**
- Install/import the adapter as `@better-auth/mongo-adapter` (`mongodbAdapter`).
- No `storeSessionInDatabase` option is used — it is not a supported adapter option.
- **Password hashing:** Better Auth uses **scrypt** by default (official default). It does **not** use bcrypt by default.
- **Password storage:** the credential password lives in the `accounts` collection with `providerId: "credential"`. It is not stored in a `users.password` field and not in `accessToken`.
- Role and seller-application fields are application-managed and server-controlled; clients cannot set `role` at signup, and every new user defaults to `role: "buyer"`.

This results in 6 application collections + Better Auth `sessions`, `accounts`, and `verification` collections, with Better Auth's `user` mapped to application `users`.

### Login/Logout Flow
1. **Login**: User submits credentials → Better Auth validates → JWT issued → Set in HttpOnly cookie
2. **Session Verification**: On every request, Better Auth middleware verifies JWT from cookie
3. **Page Reload**: JWT stored in HttpOnly cookie survives page reloads (re-verified on each request from DB)
4. **Logout**: Cookie cleared, session invalidated in Better Auth's `session` collection

### Token Storage
- **Never store JWT in localStorage** (XSS vulnerability)
- **Store in HttpOnly cookie** - accessible only by server
- **Cookie attributes**: `SameSite=lax`, `Secure` (production), `maxAge` set to token expiry

### Role Assignment (Never from Client, Always from DB)
- **Buyer**: Default role during public registration (no role field accepted). All new users are buyers.
- **Seller**: Must submit seller application through onboarding flow
  - Application status stored in `users.sellerApplication: null` (not submitted) → `'pending'` → `'approved'` → `'rejected'`
  - Admin reviews and approves/rejects application
  - Until approved, seller cannot create products or access seller endpoints
  - On approval: user's `role` is updated to 'seller' and `sellerApplication` → 'approved'
  - On rejection: user stays as `role: 'buyer'` and `sellerApplication` → 'rejected'
- **Admin**: Created via admin onboarding only, not available to public
- **Role verification middleware**: Always checks `users.role` from database, never from request body/params or JWT payload alone

---

## Authorization and Security Flow

### Role-Based Access Control (RBAC)
Three defined roles with specific permissions:

| Role | Permissions |
|------|-------------|
| **Admin** | Full access: manage users, products, orders, settings, view all analytics, moderate reviews, approve/reject seller applications, process refunds, block/unblock users |
| **Seller** | Manage own products (if approved), view own orders/analytics. **Cannot**: process refunds, approve products, approve seller applications, block users. View earnings only. |
| **Buyer** | Browse products (approved and active only), purchase products, write reviews (if verified purchase), view own order history |

**Critical Permission Fixes**:
- **Refunds are Admin-only**: Sellers must never process refunds
- **Sellers cannot approve products**: Admin-only function
- **Sellers cannot approve seller applications**: Admin-only function  
- **Sellers cannot block users**: Admin-only function
- **Sellers cannot issue refunds**: Admin-only function
- **Products default to 'pending' status**; public listing requires `status: 'approved' AND isActive: true`
- **`isVerifiedPurchase` must NOT default to true** - verified via order lookup
- **Seller role change only via admin-approved transaction**: Users cannot change their own role

### Ownership Checks
- **Rule**: All ownership checks happen on the server
- **Pattern**: Before performing any action, verify the authenticated user owns the resource
- **Implementation**: 
  1. Extract user ID from JWT (verified by Better Auth middleware)
  2. Query database to confirm ownership/authorization
  3. Only proceed if ownership confirmed
  4. Return 403 if unauthorized

### Never Trust Client Input
- Client-provided user IDs are rejected
- Client-provided role values are ignored
- All IDs come from authenticated JWT, not request body/params
- Registration never accepts `role` from client

### Security Headers
- Helmet.js for HTTP security headers
- Content-Security-Policy (CSP) via Next.js middleware
- Rate limiting on auth and payment endpoints
- Input sanitization via Zod validation

### Data Privacy
- User emails not exposed in API responses (only display name)
- Seller earnings data only visible to admin
- Payment details never exposed in client responses
- Blocked user profiles hidden from public view

### Blocked-User Enforcement
- Blocked users cannot:
  - Login to the platform
  - Access any API endpoints
  - Their profile is hidden from public browsing
- Authentication middleware checks `users.isBlocked` and returns 401 with "Account blocked" message
- Blocked status enforced on every request

### Digital Product Security
- File storage: Vercel Blob (private) or self-hosted private storage
- **Store `fileId` in MongoDB**, not raw file paths or URLs
- **Generate short-lived signed download URLs** for file access
- Never expose actual file paths or storage keys to client
- Download endpoint verifies purchase ownership before serving file

### Platform Commission (10%)
- On every order, 10% of subtotal goes to platform as commission
- Commission tracked in `orders.platformCommission` and `payments.commissionAmount`
- Seller receives 90% of subtotal (sellerNetEarning)
- Commission aggregated in dashboard stats (admin view)

---

## Dashboard Statistics (MongoDB Aggregation)

### Admin Dashboard
- Uses aggregation pipeline across all 6 application collections
- Metrics: total users, sellers, buyers, products, orders, revenue
- Top products by sales, recent activity, conversion rates
- Platform commission total

### Seller Dashboard
- Aggregation filtered by seller's own products/orders (filtered by `sellerId` from order items)
- Metrics: own sales (count), revenue (90% share of seller's subtotals), platform commission deducted from seller's sales, top products by sales, order status breakdown
- Real-time earnings calculation

### Buyer Dashboard
- Aggregation filtered by buyer's own activity (filtered by `buyerId`)
- Metrics: order history, total spent (cents), review count, wishlist items
- Personal spending analytics

All dashboard stats use MongoDB aggregation (not client-side looping) for performance and consistency.

---

## API Error Codes Summary

| Code | Meaning | When Returned |
|------|---------|---------------|
| 400 | Bad Request | Invalid input, validation failure, missing required fields |
| 401 | Unauthorized | Missing/invalid JWT, blocked account, not authenticated |
| 403 | Forbidden | Ownership check failed, role insufficient (e.g., seller trying admin function), not authorized |
| 404 | Not Found | Product, order, user not found |
| 422 | Unprocessable Entity | Validation errors (Zod), business rule violations |
| 429 | Too Many Requests | Rate limit exceeded |
| 500 | Internal Server Error | Unexpected error, stack trace sent to dev, generic message to user |
| 503 | Service Unavailable | AI provider down, maintenance mode |

---

## Role Permission Summary (Complete and Fixed)

| Endpoint | Public | Buyer | Seller (approved) | Admin |
|----------|--------|-------|-------------------|-------|
| `/api/auth/signup` | ✓ | — | — | — |
| `/api/auth/login` | ✓ | — | — | — |
| `/api/auth/logout` | ✗ | ✓ | ✓ | ✓ |
| `/api/auth/me` | ✗ | ✓ | ✓ | ✓ |
| `/api/auth/profile` | ✗ | ✓ | ✓ | ✓ |
| `/api/seller-apply` | ✗ | ✓ | ✗ | ✗ |
| `/api/seller-application` | ✗ | ✓ (own) | ✗ | ✓ (all) |
| `/api/products` | ✓ | ✓ (approved + active only) | ✓ (own approved products) | ✓ |
| `/api/products/:id` | ✓ | ✓ (approved + active) | ✓ (own approved) | ✓ |
| `/api/products` (create) | ✗ | ✗ | ✓ (approved seller only) | ✗ |
| `/api/products/:id` (update) | ✗ | ✗ | ✓ (owner only) | ✗ |
| `/api/cart` (add) | ✗ | ✓ (own cart) | ✗ | ✗ |
| `/api/cart` (get) | ✗ | ✓ (own cart) | ✗ | ✗ |
| `/api/orders` (create from cart) | ✗ | ✓ | ✗ | ✗ |
| `/api/orders` (list own) | ✗ | ✓ (own) | ✓ (orders containing own items) | ✓ |
| `/api/orders/:id` | ✗ | ✓ (own order) | ✓ (own items only) | ✓ |
| `/api/payments/initialize` | ✗ | ✓ (own order) | ✗ | ✗ |
| `/api/payments/verify` | ✓ (provider webhook, signature-verified) | ✗ | ✗ | ✗ |
| `/api/reviews` (create) | ✗ | ✓ (verified purchase only) | ✗ | ✗ |
| `/api/reviews/:reviewId` (delete/update) | ✗ | Author only | ✗ | Admin |
| `/api/products/:id/reviews` | ✓ (approved reviews only) | ✓ | ✓ | ✓ |
| `/api/admin/reviews/:reviewId/moderate` | ✗ | ✗ | ✗ | ✓ |
| `/api/dashboard/stats` | ✗ | ✗ | ✗ | ✓ |
| `/api/dashboard/seller-stats` | ✗ | ✗ | ✓ (own data only) | ✗ |
| `/api/dashboard/buyer-stats` | ✗ | ✓ (own data only) | ✗ | ✗ |
| `/api/categories` | ✓ | ✓ | ✓ | ✓ |
| `/api/products/recommendations` | ✗ | ✓ | ✗ | ✗ |
| `/api/admin/seller-applications` | ✗ | ✗ | ✗ | ✓ |
| `/api/admin/seller-applications/:id/approve` | ✗ | ✗ | ✗ | ✓ |
| `/api/admin/seller-applications/:id/reject` | ✗ | ✗ | ✗ | ✓ |
| `/api/admin/products/:id/approve` | ✗ | ✗ | ✗ | ✓ |
| `/api/admin/products/:id/reject` | ✗ | ✗ | ✗ | ✓ |
| `/api/admin/products/:id/archive` | ✗ | ✗ | ✗ | ✓ |
| `/api/admin/users` | ✗ | ✗ | ✗ | ✓ |
| `/api/admin/users/:id/block` | ✗ | ✗ | ✗ | ✓ |
| `/api/admin/users/:id/unblock` | ✗ | ✗ | ✗ | ✓ |
| `/api/admin/orders` | ✗ | ✗ | ✗ | ✓ |
| `/api/admin/orders/:id/refund` | ✗ | ✗ | ✗ | ✓ |
| `/api/admin/payments` | ✗ | ✗ | ✗ | ✓ |
| `/api/downloads/history` | ✗ | ✓ (own verified purchases) | ✗ | ✗ |
| `/api/downloads/:productId` | ✗ | ✓ (verified purchase only) | ✗ | ✗ |

---

## AI-Powered Product Recommendations

### Express Backend Integration
- AI recommendation endpoint: `GET /api/products/recommendations`
- AI provider configured through environment variables (e.g., OPENAI_API_KEY, etc.)
- Product context supplied to the model: category, price range, tags, recent order history, verified purchase ratings
- Recommendation response format: array of product summaries with `id`, `title`, `price`, `fileType`, `reason`
- Loading and error handling (503 if AI provider unavailable, fallback to trending products)
- Safe handling of AI-generated output: validate and sanitize before returning to client

### Recommendation Algorithm (Express middleware)
1. Analyze buyer's order history (from `orders` collection)
2. Find frequently purchased categories (from `products` + `categories`)
3. Find high-rated products (from `reviews` collection where `isVerifiedPurchase` is verified against orders)
4. Find products with similar tags (from `products.tags`)
5. Return top 5-10 recommendations sorted by relevance score
6. All computation done in Express backend, not client-side

---

## Cross-Collection Ownership Enforcement

### Critical Security Pattern
Every mutating endpoint must enforce ownership at the server level:

1. **Extract user ID** from Better Auth JWT (middleware attaches `req.user` from verified cookie)
2. **Query database** to confirm the user's role and ownership
3. **Check conditions** before proceeding:
   - Seller must have `sellerApplication: 'approved'` AND `role: 'seller'`
   - Buyer must have a verified purchase: an order with `buyerId` matching, `status: 'paid'`, `paymentVerified: true`, and `items.$elemMatch: { productId }`
   - Admin must have `role: 'admin'`
   - Blocked users (`isBlocked: true`) are rejected immediately
   - Products must have `status: 'approved'` AND `isActive: true` to be publicly listed or sold
   - Order items contain the product and applicable seller
4. **Return 403** if any check fails

### Never Trust Client-Provided IDs
- Product IDs in API requests must be verified against DB
- Order IDs must be verified against user's order history
- User IDs in URLs must match the authenticated user from JWT
- Role values from client are ignored; always checked from `users.role` in database
- Item price snapshots from checkout time are used; never trust client-provided prices after purchase

---

## Seller Role Transition Flow (Exact)

```
1. PUBLIC SIGNUP
   → User registers with name + email + password
   → Role automatically set to 'buyer' (role field NOT accepted from client)
   → sellerApplication defaults to null
   → User gains immediate buyer access

2. SELLER APPLICATION (Buyer → Seller)
   → Authenticated buyer navigates to seller onboarding
   → Submits: storeName, description, contactPhone, bankAccountName, bankAccountNumber, bankName, taxId (optional)
   → POST /api/seller-apply
   → User's record updated: sellerApplication → 'pending', role stays 'buyer'
   → Application enters admin review queue

3. ADMIN REVIEW
   → Admin views pending seller applications
   → Admin approves or rejects each application
   → On approval:
     • Users.updateOne: { role: 'seller', sellerApplication: 'approved' }
     • User gains seller privileges (create products, access seller endpoints)
   → On rejection:
     • Users.updateOne: { sellerApplication: 'rejected' }
     • User stays as buyer, role remains 'buyer'
     • Rejection reason stored for user visibility

4. SELLER OPERATIONS (Approved Only)
   → Seller can create products (status defaults to 'pending'), manage own products
   → Seller cannot: approve products, approve applications, block users, issue refunds
   → All seller actions have ownership checks against sellerId from order items

5. ROLE TRANSITION CONFLICTS PREVENTED
   → Client cannot change role via request body
   → Role changes only via admin-approved database transaction
   → Seller application status verified on every seller-protected endpoint
   → Users cannot change their own role or account status
   → Blocked users cannot perform authenticated platform actions
   → Product edits may require status → 'pending' then admin re-approval
```

---

## Digital Product Download Security

### Download Flow
1. Buyer purchases product → order items contain sellerId and price snapshots → payment verified → order status → 'paid'
2. Download endpoint: `GET /api/downloads/:productId`
3. Endpoint verifies:
   - User is authenticated (JWT cookie) and has role `buyer`
   - User is not blocked (`users.isBlocked: false`)
   - User had a verified purchase: order exists in `orders` collection where `buyerId` matches authenticated user, `paymentVerified: true`, order `status: 'paid'`, and `items.$elemMatch: { productId }`
   - Product has `status: 'approved'` (moderation check)
4. If all checks pass, signed download URL returned
5. URL time-limited (e.g., 24 hours) and authenticated (contains signed JWT or signed token)
6. Actual file stored in private storage with `fileId` reference (not exposed to client)

### Never Expose
- Actual file paths or storage keys to client
- Direct storage URLs without authentication
- Other users' purchase information
- Raw `fileId` or storage identifiers without proper authorization

---

## Payment Calculation (Consistent Formula)

### One Consistent Formula Across All Documents
- **subtotal**: Sum of item price snapshots × quantities (from order items, in cents)
- **platformCommission**: `Math.floor(subtotal × 0.10)` (10% of subtotal, integer minor currency units)
- **sellerNetEarning**: `subtotal - platformCommission` (seller receives 90%)
- **total (buyer payable amount)**: `subtotal` (buyer pays subtotal only — no surcharge)
- **payment amount**: `total` = `subtotal` (amount charged to the gateway)
- **commissionAmount (in payments record)**: `Math.floor(subtotal × 0.10)` where payment amount matches order subtotal

### Example Calculation
- 3 items in cart: $10.00, $25.00, $15.00
- subtotal = 1000 + 2500 + 1500 = 5000 cents ($50.00)
- platformCommission = Math.floor(5000 × 0.10) = 500 cents ($5.00)
- sellerNetEarning = 5000 - 500 = 4500 cents ($45.00)
- total = 5000 cents ($50.00)
- payment amount = 5000 cents (paid to platform; 4500 → seller, 500 → platform commission)
- payments.commissionAmount = 500

### Payment Flow
1. Cart (draft order) → Order creation with `status: 'pending'`, `paymentVerified: false`, `paymentAmount: subtotal`
2. Payment initialization (Stripe/SSLCommerz) for `payment amount` (= subtotal)
3. Webhook verification → order `status: 'paid'`, `paymentVerified: true`, `payments.commissionAmount` set
4. Seller receives earnings (`sellerNetEarning`) via payout process (separate from order payment)
5. Failed payments: `payments.status: 'failed'`, order remains in its current state (no download access, buyer notified)
6. Cancelled payments: `payments.status: 'cancelled'`, order/cart state preserved (no download access)

### Webhook Verification and Idempotency (Server-Side Only)
- Provider webhook endpoint: `POST /api/payments/verify` (provider-specific raw payload; signature verified with the provider's official mechanism: Stripe `Stripe-Signature` header verification using the webhook signing secret, or SSLCommerz IPN validation via the provider's official validation API)
- Client requests cannot mark payments as verified; no generic request-body `signature` field is trusted
- Provider transaction/event IDs are validated against the initialized payment/order (provider, amount, currency)
- Processing is idempotent: duplicate webhooks cannot create duplicate payments, seller earnings, or commission
- Order/payment status transitions follow the schema (`payments.status: 'verified'`, `orders.status: 'paid'`, `paymentVerified: true`)
- Commission recorded exactly once: `payments.commissionAmount = order.platformCommission` with the same largest-remainder allocation stored on order items

### Refund Flow
1. Admin processes refund via `POST /api/admin/orders/:id/refund`
2. `order.status: 'refunded'`
3. `payments.status: 'refunded'`
4. Platform commission refunded proportionally or as full reversal
5. Seller notified of refund
6. Buyer gains download access revoked (if already provided)

---

## Environment Variables (Documentation Only)

No `.env` files or secrets are committed. Future implementation will use environment variables (and an example file without real values created during Phase 1):

| Variable | Scope | Purpose |
|----------|-------|---------|
| `NODE_ENV` | Server | Runtime environment (`development`/`production`) |
| `PORT` | Server | Express server port |
| `MONGODB_URI` | Server | MongoDB connection string |
| `BETTER_AUTH_SECRET` | Server | Better Auth signing secret |
| `BETTER_AUTH_URL` | Server | Better Auth base URL |
| `CLIENT_ORIGIN` | Server | Allowed CORS origin (client URL) |
| `PAYMENT_PROVIDER` | Server | Pending decision: `stripe` or `sslcommerz` |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Server | Used only if Stripe is selected (pending) |
| `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD` | Server | Used only if SSLCommerz is selected (pending) |
| `AI_PROVIDER`, provider API key (e.g. `OPENAI_API_KEY`) | Server | AI provider configuration (pending provider choice) |
| Storage provider credentials (e.g. BLOB/S3) | Server | Private file storage (pending provider choice) |
| `NEXT_PUBLIC_API_URL` | Client | Public backend API base URL (no secrets) |

Client-side code must never receive server secrets. Payment, AI, storage, and database credentials remain server-only.

---

## Summary of Critical Corrections (All Documents)

| # | Area | Correction |
|---|------|-----------|
| 1 | Product status | `status: 'pending'` default; never default 'approved'. Values: pending, approved, rejected, archived. Public queries require `status: 'approved' AND isActive: true`. |
| 2 | Multi-vendor orders | Removed `orders.sellerId`. Each order item contains its own `sellerId`. Order may contain products from multiple sellers. |
| 3 | Better Auth collections | 6 application collections only. Better Auth `user` mapped via `modelName: "users"` to avoid double-counting. `session`, `account`, `verification` as configured. |
| 4 | Seller application state | `sellerApplication: null` by default. Null = user has not submitted application. Not automatically 'pending' for every new user. |
| 5 | Cart lifecycle | Draft orders within `orders` collection with `type: 'cart'` and `status: 'draft'`; one active cart per buyer. No 7th collection. |
| 6 | Password storage | Follow Better Auth MongoDB adapter design. No duplicate `users.password` field. |
| 7 | Private storage | `fileId` references storage system identifier. Never expose raw paths/URLs. Signed short-lived download URLs for access. |
| 8 | Payment calculation | One consistent formula: `subtotal`, `Math.floor(subtotal × 0.10)` commission, seller 90%, buyer `total = subtotal`, `paymentAmount = subtotal`. Commission is deducted from seller share, never added to the buyer total. |
| 9 | `isVerifiedPurchase` | Must default to false, not true. Verified via order lookup. |
| 10 | Product edits re-approval | Important product edits (price, fileType) may require `status → 'pending'` then admin re-approval. |
| 11 | Product status distinction | `status` = moderation approval (pending/approved/rejected/archived). `isActive` = visibility flag. Both must be true for public listing. |
| 12 | Seller cannot refund | Refunds Admin-only exclusively; sellers never process refunds. |

---

## Cross-document Consistency Report

| Topic | PROJECT_ARCHITECTURE.md | DATABASE_SCHEMA.md | API_DOCUMENTATION.md | DEVELOPMENT_ROADMAP.md | REQUIREMENT_CHECKLIST.md |
|-------|----------------------|-------------------|---------------------|----------------------|-----------------------|
| **Product status** | `status: 'pending'` default; re-approval on edit | `status: pending/approved/rejected/archived`, default: pending | Products endpoint filters by `status: approved` AND `isActive: true` | Phase 3: product status fields, re-approval logic | `[ ]` Pending - design verified |
| **Multi-vendor orders** | items array with sellerId per item | items array, no orders.sellerId | Order creation from cart has items with sellerId, per-item commission | Phase 4: draft orders, items structure with sellerId | `[ ]` Pending - model corrected |
| **Better Auth collections** | 6 app + Better Auth, user mapped via modelName | 6 application + up to 3 Better Auth (user mapped), session/account/verification | Auth endpoints, JWT from cookie, Better Auth configured | Phase 2: Better Auth config with modelName | `[ ]` Pending - config verified |
| **Seller application state** | `sellerApplication: pending|approved|rejected`, null default | `sellerApplication: null` by default, then pending/approved/rejected | Seller apply/review endpoints, role update on approval | Phase 3: seller onboarding, null default important | `[ ]` Pending - null default verified |
| **Cart lifecycle** | Draft orders within orders collection | `type: 'cart'` + `status: 'draft'`, one active cart per buyer | Cart endpoints, checkout conversion, payment flow | Phase 4: cart management, draft→normal conversion | `[ ]` Pending - lifecycle designed |
| **Product file storage** | Private storage, signed URLs | `fileId` reference, never expose paths/URLs | Download endpoint, signed URL generation | Phase 5: private storage, fileId design, downloads | `[ ]` Pending - fileId design verified |
| **Payment calculation** | Consistent formula across all docs | One consistent formula: subtotal, 10% commission, seller 90% | Payment endpoints, commission tracking, currency = cents | Phase 4: payment integration, payment formula | `[ ]` Pending - formula verified |
| **isVerifiedPurchase** | Must NOT default to true | Default: false, verified via order lookup | Review creation endpoint, verified purchase check | Phase 5: reviews, verification from orders | `[ ]` Pending - default false verified |
| **Product edits re-approval** | Important edits may require re-approval | Edits may require status → pending re-approval | Product update endpoint moderation considerations | Phase 3: product moderation, re-approval on edit | `[ ]` Pending - logic documented |

All `[ ]` items remain unchecked (no features marked completed). All mandatory requirements preserved. All contradictions resolved across all six documentation files (including FINAL_REPORT.md).

Better Auth configuration clarified (6 application collections + mapped user via modelName + session/account/verification).
Product status design finalized (pending → approved/rejected/archived, not isApproved).
Multi-vendor orders: items[] sellerId, no single orders.sellerId.
Cart: draft orders within orders collection, no 7th collection.
Payment: one consistent formula with integer minor currency units.
`isVerifiedPurchase: false` default, verified via order lookup.
Product edits may require re-approval with status → pending.
No application code written.