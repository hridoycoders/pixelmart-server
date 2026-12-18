# API DOCUMENTATION – PixelMart

## Overview
RESTful API built with Express.js, grouped by module. All endpoints follow consistent patterns and error handling.

**Base URL**: `https://api.pixelmart.com` (or `http://localhost:5000` in development). Every endpoint path is prefixed with `/api/`.

**Authentication**: Better Auth database-backed session referenced by an HttpOnly cookie (default `@better-auth/mongo-adapter` behavior; sessions persisted in `sessions`; no `storeSessionInDatabase` option). Better Auth middleware verifies the session against the database and attaches `req.user` to authenticated requests.

**Conventions**:
- All endpoints use the `/api/` prefix.
- List endpoints accept `page` (default `1`) and `limit` (default `10`, max `50`) and return pagination metadata as `data.meta: { page, limit, total, totalPages }`.
- Authentication, required role, ownership check, and error responses are stated for each endpoint. Ownership checks always run on the server against the database.

**Response Format**:
```json
{
  "success": true,
  "data": {
    "...": "...",
    "meta": { "page": 1, "limit": 10, "total": 0, "totalPages": 0 }
  }
}
```
(`meta` is included inside `data` for list endpoints.)

**Error Format**:
```json
{
  "success": false,
  "error": "Descriptive error message",
  "code": "ERR_XXXX"
}
```

**Never allow users to select their role during registration.** All new users default to `role: 'buyer'`. Role assignment happens through onboarding flow only.

---

## Authentication Module

### 1. POST /api/auth/signup
**Description**: Register a new user account (buyer default role)
**Auth**: Public (no auth required)
**Method**: POST
**Request Body**:
```json
{
  "name": "string",
  "email": "string (email)",
  "password": "string (min 8 chars)"
}
```
**NOT ALLOWED**: `role` field in request body. All new users default to `role: 'buyer'`.

**Response (201)**:
```json
{
  "success": true,
  "data": {
    "user": {
      "id": "string",
      "name": "string",
      "email": "string",
      "role": "buyer",
      "sellerApplication": null,
      "isBlocked": false
    }
  }
}
```

### 2. POST /api/auth/login
**Description**: Login user and set authentication cookie
**Auth**: Public
**Method**: POST
**Request Body**:
```json
{
  "email": "string (email)",
  "password": "string"
}
```
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "message": "Logged in successfully"
  }
}
```
**Note**: Sets HttpOnly Better Auth session cookie (database-backed session in `sessions` collection)

### 3. POST /api/auth/logout
**Description**: Logout user and clear authentication cookie
**Auth**: Requires authentication
**Method**: POST
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "message": "Logged out successfully"
  }
}
```

### 4. GET /api/auth/me
**Description**: Get current authenticated user profile
**Auth**: Requires authentication (Better Auth session cookie)
**Method**: GET
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "user": {
      "id": "string",
      "name": "string",
      "email": "string",
      "role": "string",
      "isEmailVerified": false,
      "isBlocked": false,
      "sellerApplication": "pending|approved|rejected|null",
      "sellerContactInfo": { "storeName": "...", "contactPhone": "...", "description": "..." } | null
    }
  }
}
```

### 5. PUT /api/auth/profile
**Description**: Update authenticated user profile
**Auth**: Requires authentication
**Method**: PUT
**Request Body**:
```json
{
  "name": "string (optional)",
  "profileImage": "string (URL, optional)"
}
```
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "user": { /* updated user object */ }
  }
}
```

---

## Seller Application Module

### 6. POST /api/seller-apply
**Description**: Submit seller application (buyers become sellers)
**Auth**: Requires authentication, role: 'buyer'
**Method**: POST
**Request Body**:
```json
{
  "storeName": "string",
  "description": "string (optional)",
  "contactPhone": "string",
  "bankAccountName": "string",
  "bankAccountNumber": "string",
  "bankName": "string",
  "taxId": "string (optional)"
}
```
**Response (201)**:
```json
{
  "success": true,
  "data": {
    "application": {
      "id": "string",
      "status": "pending",
      "submittedAt": "date",
      "storeName": "string"
    }
  }
}
```
**Note**: User's `role` remains `buyer` until approved; `users.sellerApplication = 'pending'`

### 7. GET /api/seller-application
**Description**: Get current user's seller application status
**Auth**: Requires authentication
**Method**: GET
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "application": {
      "status": "pending|approved|rejected",
      "submittedAt": "date",
      "storeName": "string",
      "reviewedBy": "adminId (optional)",
      "reviewedAt": "date (optional)",
      "rejectionReason": "string (optional)"
    }
  }
}
```

**Important**: If user has never submitted application, `sellerApplication` is `null` and `role` is `'buyer'`.

---

## Products Module

### Product Status Design (Mandatory)
Products use status: `pending` → `approved` → can be set to `rejected` or `archived`. Default is `pending`.

### 8. GET /api/products
**Description**: List products with search, filtering, sorting, and pagination
**Auth**: Public (no auth required)
**Method**: GET
**Query Parameters**:
- `page` (default: 1)
- `limit` (default: 10, max: 50)
- `search` (text search in `title`, `shortDescription`, `fullDescription`, and `tags`)
- `category` (filter by category slug)
- `minPrice` (minimum price in poisha)
- `maxPrice` (maximum price in poisha)
- `sortBy` (field to sort by: 'price', 'createdAt', 'downloadCount', 'rating')
- `sortOrder` ('asc' or 'desc', default: 'desc')
- `tags` (comma-separated list of tags to filter)
- `fileType` (enum: 'pdf', 'mp3', 'mp4', 'zip', 'docx', 'other')
- `status` (filter by product status: 'pending', 'approved', 'rejected', 'archived'; default: 'approved')
- `isActive` (boolean, default: true). **Public listings require BOTH `status: 'approved'` AND `isActive: true`.**

**Response (200)**:
```json
{
  "success": true,
  "data": {
    "products": [/* product objects */],
    "meta": {
      "page": 1,
      "limit": 10,
      "total": 50,
      "totalPages": 5
    }
  }
}
```

### 9. GET /api/products/:id
**Description**: Get single product by ID
**Auth**: Public
**Method**: GET
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "product": { /* full product object with all fields */ }
  }
}
```
**Response (404)**: Product not found

### 10. POST /api/products
**Description**: Create a new product (Seller only, must be approved)
**Auth**: Requires authentication, role: 'seller', seller must have `sellerApplication: 'approved'`
**Method**: POST
**Request Body (multipart/form-data)**:
```json
{
  "title": "string",
  "shortDescription": "string",
  "fullDescription": "string",
  "price": "number (poisha)",
  "discountPrice": "number (poisha, optional; null = no discount)",
  "categoryId": "ObjectId string",
  "fileType": "enum ['pdf', 'mp3', 'mp4', 'zip', 'docx', 'other']",
  "tags": ["string"]
}
```
**Form Fields**:
- `file`: digital product file (uploaded to private AWS S3 bucket; server stores the S3 object key in `fileId`, plus `fileOriginalName` and `fileSize` metadata — never expose raw path/URL/object key publicly; not implemented in Phase 1)
- `thumbnailImage`: optional thumbnail upload (server stores private AWS S3 object key in `thumbnailImageId`)
- `previewImages`: optional multiple preview image uploads (server stores `previewImageIds` S3 object keys)

**Server-Managed Fields**: `sellerId` (from authenticated session), `status` (default `'pending'`), `isActive` (default `true`), `downloadCount` (default `0`), and moderation fields are never accepted from the client.

**Response (201)**:
```json
{
  "success": true,
  "data": {
    "product": { /* created product object */ }
  }
}
```
**Error (403)**: Seller not approved (`sellerApplication !== 'approved'`), role is not `seller`, or product status/moderation fields were supplied by the client.

**Important**: Newly created products have `status: 'pending'` by default. They are not visible in public listings until admin approves via `POST /api/admin/products/:id/approve`.

### 11. PUT /api/products/:id
**Description**: Update a product (Seller only, own products)
**Auth**: Requires authentication, role: 'seller', ownership check
**Method**: PUT
**Request Body**: Same fields as create (partial updates allowed, including `discountPrice`). Server-managed fields (`sellerId`, `status`, `isActive`, `downloadCount`) are ignored if sent by the client.

**Response (200)**:
```json
{
  "success": true,
  "data": {
    "product": { /* updated product object */ }
  }
}
```
**Error (403)**: Not product owner or seller not approved

**Important**: Important product edits (price changes, fileType changes) require re-approval:
- Product `status → 'pending'`
- Admin must re-approve via `POST /api/admin/products/:id/approve`
- Until approved, product not visible in public listings

---

## Cart and Order Items Module

### Multi-vendor Order Items (Mandatory Fix)

**Every order item** contains its own seller reference. No single `orders.sellerId`.

### Checkout Flow (One-Page Checkout — Final)

- Checkout is one page combining **cart review/edit, server-derived order summary, and payment initiation** in a single experience. There is no multi-step checkout wizard.
- The page uses these backend endpoints in sequence: cart endpoints (`POST/GET/DELETE /api/cart`) → `POST /api/orders` (creates pending order from active cart) → `POST /api/payments/initialize` (SSLCOMMERZ Hosted Payment Page `paymentUrl`) → browser redirect.
- Order summary is server-derived from product price snapshots in BDT poisha (`subtotal`, `total = subtotal`, `platformCommission = Math.floor(subtotal × 0.10)` shown only as seller-share deduction where displayed; never added to buyer total). Client-supplied amounts, commission, currency, or payment status are ignored/rejected.
- Checkout UI is **Phase 4**; not implemented in Phase 1.

#### 12. POST /api/cart
**Description**: Add item to buyer's cart
**Auth**: Requires authentication, role: 'buyer'
**Method**: POST
**Request Body**:
```json
{
  "productId": "objectId",
  "quantity": "number (default: 1)"
}
```
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "cart": {
      "items": [
        {
          "productId": "ObjectId",
          "productTitle": "string (product lookup for display)",
          "price": number,     // price snapshot in poisha at add-time
          "quantity": number,
          "sellerId": "string"   // Better Auth user ID — each item has its own seller
        }
      ],
      "subtotal": number,         // Sum of all item price × quantity
      "platformCommission": 0,    // Commission is calculated at checkout/order creation, not stored in cart
      "total": number             // = subtotal (buyer pays subtotal only)
    }
  }
}
```
**Important**: Cart total is `subtotal` only. The 10% platform commission is calculated at checkout/order creation and deducted from the seller's share using the largest-remainder allocation method — it is never added to the buyer's total or stored in the cart.

#### 13. GET /api/cart
**Description**: Get current buyer's cart
**Auth**: Requires authentication, role: 'buyer'
**Method**: GET
**Response (200)**:
Same structure as POST /api/cart

#### 14. DELETE /api/cart/:itemId
**Description**: Remove item from cart
**Auth**: Requires authentication, role: 'buyer'
**Method**: DELETE
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "message": "Item removed from cart"
  }
}
```

#### 15. POST /api/orders
**Description**: Create an order from the buyer's active draft cart (Buyer purchases products)
**Auth**: Requires authentication, role: 'buyer'; ownership check confirms the cart belongs to the authenticated buyer
**Method**: POST
**Request Body**: None — the server converts the buyer's active cart (`type: 'cart'`, `status: 'draft'`) using server-side product price snapshots. No client-supplied amounts, commission, sellerId, or payment status are accepted.
**Response (201)**:
```json
{
  "success": true,
  "data": {
    "order": {
      "id": "string",
      "status": "pending",
      "type": "normal",
      "isActiveCart": false,
      "items": [
        {
          "productId": "ObjectId",
          "productTitle": "string",    // Snapshot at checkout
          "sellerId": "string",        // Better Auth user ID — each item's seller
          "price": number,             // Price snapshot at checkout (poisha)
          "quantity": number,
          "commission": number,        // Per-item commission allocated by largest-remainder
          "sellerEarning": number      // Per-item seller net earning = item subtotal − item commission
        }
      ],
      "subtotal": number,          // Sum of all item price × quantity (poisha)
      "platformCommission": number, // Math.floor(subtotal × 0.10)
      "total": number,             // = subtotal (buyer payable; no additional commission)
      "paymentAmount": number,     // = total = subtotal (amount charged to payment gateway)
      "buyerId": "string",         // Better Auth user ID (string)
      "paymentVerified": false
    }
  }
}
```
**Note**: Triggers payment gateway initialization flow; order items stored in `orders.items` array with per-item `sellerId`, price snapshots, and commission allocations.

**Important**: 
- An order may contain products from multiple sellers (`items[i].sellerId` differs)
- There is **no** top-level `orders.sellerId`; each item carries its own `sellerId`
- `platformCommission = Math.floor(subtotal × 0.10)`
- Per-item commission allocation uses the largest-remainder method with deterministic tie-breaker (lower item index first); `Σ(item.commission) === order.platformCommission` and `Σ(item.sellerEarning) + order.platformCommission === subtotal`
- `total = subtotal`, `paymentAmount = total = subtotal` (buyer pays subtotal only; commission is deducted from seller share)
- Failed/cancelled payments update `payments.status` to `'failed'`/`'cancelled'`; the order remains in its current state (no download access)

---

## Orders Module

### 16. GET /api/orders
**Description**: List orders for the authenticated user
**Auth**: Requires authentication. Buyers receive their own orders (`orders.buyerId === req.user.id`). Sellers receive orders containing their own items (`orders.items.sellerId === req.user.id`, with seller items filtered/visibility-checked). Ownership is derived from the database, never from a client-supplied role parameter. Admin uses `/api/admin/orders`.
**Method**: GET
**Query Parameters**:
- `page` (default: 1)
- `limit` (default: 10, max: 50)
- `status` (optional): filter by order status (`pending`, `paid`, `failed`, `refunded`, `draft`)

**Response (200)**:
```json
{
  "success": true,
  "data": {
    "orders": [/* order objects */],
    "meta": { "page": 1, "limit": 10, "total": 0, "totalPages": 0 }
  }
}
```

### 17. GET /api/orders/:id
**Description**: Get single order details
**Auth**: Requires authentication; ownership check: buyer owns order (`buyerId === req.user.id`), or seller has an item in the order (`items.sellerId === req.user.id`), or admin. Otherwise 403.
**Method**: GET
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "order": { /* full order object with items array and per-item seller references */ }
  }
}
```
**Response (404)**: Order not found
**Response (403)**: Authenticated user has no ownership/role access to this order

---

## Payments Module

### SSLCOMMERZ Integration Decision (Final)

- **Provider**: SSLCOMMERZ — fixed. Stripe is removed from scope.
- **Currency**: `BDT` (equivalently `currency_type: 'BDT'`). Internal amounts are integer poisha (1 BDT = 100 poisha); convert to decimal BDT strings only at the SSLCOMMERZ boundary using exact integer math (e.g., 5000 → `"50.00"`).
- **Integration**: Hosted Payment Page — server calls Session API and redirects buyer to returned `GatewayPageURL`. Easy Checkout embedded JS is not used.
- **Environments**: Sandbox first during development (`https://sandbox.sslcommerz.com`), production/live later (`https://securepay.sslcommerz.com`). `SSLCOMMERZ_ENV` (`sandbox|live`) selects endpoints; `SSLCOMMERZ_STORE_ID` and `SSLCOMMERZ_STORE_PASSWORD` come from server-only environment variables (sandbox credentials in development; live credentials configured later in production). Never commit credentials or expose them to the client.
- **Session API**: `POST {SSLCOMMERZ base}/gwprocess/v4/api.php` (`application/x-www-form-urlencoded`), using server-generated unique `tran_id`, `total_amount` (decimal BDT), `currency=BDT`, `success_url`, `fail_url`, `cancel_url`, `ipn_url`, and mandatory product/customer fields.
- **Order Validation API**: `GET {SSLCOMMERZ base}/validator/api/validationserverAPI.php?val_id=...&store_id=...&store_passwd=...&format=json`. Response `status` `VALID` or `VALIDATED` means successful transaction (repeated validation); `INVALID_TRANSACTION` means invalid `val_id` and must be rejected.
- **Callbacks/IPN**: `success_url` = `${SERVER_PUBLIC_URL}/api/payments/callback/success`, `fail_url` = `${SERVER_PUBLIC_URL}/api/payments/callback/fail`, `cancel_url` = `${SERVER_PUBLIC_URL}/api/payments/callback/cancel`, `ipn_url` = `${SERVER_PUBLIC_URL}/api/payments/ipn`. Browser callbacks are never trusted as payment confirmation; canonical confirmation is server-side Order Validation API validation of IPN/callback data.

### Payment Status Handling (Authoritative Rules)

| SSLCOMMERZ status | Server handling | Payment status | Order state | Delivery |
|-------------------|-----------------|----------------|-------------|----------|
| `VALID` | Require Order Validation API `status` in `VALID`/`VALIDATED`; validate `tran_id`, exact amount (BDT), `currency`/`currency_type = BDT`, and `val_id`. Then record commission once. | `verified` (or rejected/no change if validation fails) | `paid`, `paymentVerified: true` | Allowed only if validated `risk_level = 0`; held when `risk_level = 1` until admin release |
| `FAILED` | Valid non-success IPN for matching pending attempt; no delivery; paid orders never downgraded | `failed` | Remains `pending` (retry allowed) | Blocked |
| `CANCELLED` | Valid non-success IPN for matching pending attempt; order/cart state preserved | `cancelled` | Remains `pending` (retry allowed) | Blocked |
| `EXPIRED` | Payment session timed out; buyer must initialize a new attempt | `expired` | Remains `pending` (retry with new `tran_id` allowed) | Blocked |
| `UNATTEMPTED` | Customer did not select/pay through any channel; no delivery | `unattempted` | Remains `pending` (retry allowed) | Blocked |
| `risk_level = 1` (validated response) | Payment is verified/paid, but `deliveryHold: true` on payment and order; admin verifies documents and releases hold | `verified` | `paid`, `paymentVerified: true`, `deliveryHold: true` | Blocked until `POST /api/admin/orders/:id/release-hold` |

- **Never trust callback parameters**: Success/Fail/Cancel callback bodies are browser redirects; they cannot by themselves mark a payment verified, failed, cancelled, paid, or grant download access. They redirect the browser to client result pages after safe handling; client queries `GET /api/payments/:orderId` for canonical state.
- **Idempotency**: `payments.tranId` is unique per attempt; `payments.providerPaymentId` stores validated `val_id` under a partial unique index. Duplicate IPNs/callbacks return 200 without re-crediting seller earnings/commission or changing finalized state.

### 18. POST /api/payments/initialize
**Description**: Create a payment attempt and SSLCOMMERZ Hosted Payment Page session (backend-only) for a pending order.
**Auth**: Requires authentication, role: `buyer`; ownership check confirms `orderId` belongs to the authenticated buyer and order is in `pending` unpaid state.
**Method**: POST
**Request Body**:
```json
{
  "orderId": "ObjectId string"
}
```
`provider` is fixed to `sslcommerz` (not client-selectable). The amount is always derived server-side from the order (`paymentAmount = order.total = order.subtotal = 5000` poisha for BDT 50.00). Client-supplied amounts, currency overrides, commission, provider, callback URLs, or payment status are rejected/ignored.

**Server-Side Session API Call**:
1. Generate a unique `tranId` (`tran_id`, ≤30 chars) and create a `payments` document with `orderId`, `provider: 'sslcommerz'`, `tranId`, `amount: order.paymentAmount`, `currency: 'BDT'`, `status: 'pending'`, `commissionAmount: 0`.
2. Build callback/IPN URLs from `SERVER_PUBLIC_URL`: `success_url` → `/api/payments/callback/success`, `fail_url` → `/api/payments/callback/fail`, `cancel_url` → `/api/payments/callback/cancel`, `ipn_url` → `/api/payments/ipn`.
3. Call the SSLCOMMERZ Session API (`POST https://sandbox.sslcommerz.com/gwprocess/v4/api.php` in development; live URL in production) with `store_id`, `store_passwd` (from server env only), `total_amount` as exact decimal BDT string derived from integer poisha, `currency=BDT`, `tran_id`, `success_url`, `fail_url`, `cancel_url`, `ipn_url`, and mandatory product/customer fields: `product_name`, `product_category`, `product_profile=non-physical-goods`, `num_of_item`, `product_amount`, `shipping_method=NO`, `cus_name`, `cus_email`, `cus_add1`, `cus_city`, `cus_state`, `cus_postcode`, `cus_country`, `cus_phone` (plus any additional mandatory fields required by SSLCOMMERZ for the merchant profile). `value_a`/`value_b` may carry opaque order/payment references, but server always maps via `tranId`.
4. Require Session API response `status: 'SUCCESS'` and non-empty `GatewayPageURL`; otherwise mark the attempt `failed` and return 503 `ERR_PAYMENT_GATEWAY_UNAVAILABLE`.

**Response (201)**:
```json
{
  "success": true,
  "data": {
    "payment": {
      "id": "ObjectId string",
      "orderId": "ObjectId string",
      "provider": "sslcommerz",
      "tranId": "string",
      "amount": 5000,
      "currency": "BDT",
      "status": "pending"
    },
    "paymentUrl": "https://sandbox.sslcommerz.com/gwprocess/v4/gw.php?... (GatewayPageURL)"
  }
}
```
**Note**: Client redirects the browser to `paymentUrl` (SSLCOMMERZ Hosted Payment Page). No store credentials, `store_passwd`, or validation secrets are returned. There is no Stripe-style `clientSecret` field. Initialization does not confirm payment; confirmation happens only through validated IPN/callback reconciliation with the Order Validation API.

### 19. Payment Callback URLs (Success, Fail, Cancel)

SSLCOMMERZ redirects the buyer's browser to these server endpoints after checkout. All three are **public browser POST callbacks** and their body/form/query parameters are **untrusted**. They must never by themselves mark a payment verified, failed, or cancelled, or grant download access; the canonical state is updated only by validated IPN processing (and success callback runs the same strict Order Validation API verification routine when possible). Each endpoint responds with an HTTP `302` redirect to the corresponding client page and does not expose credentials or raw storage data. Malformed/unknown `tran_id` requests return `400 ERR_INVALID_IPN` with no state change.

#### 19a. POST /api/payments/callback/success
**Description**: Browser redirect target for `success_url`. If `tran_id` maps to a payment and `status === 'VALID'` with `val_id` present, server runs the same strict Order Validation API verification as IPN (must return `VALID`/`VALIDATED`, matching `tran_id`, exact BDT amount, currency `BDT`, and `val_id`). It records verified/paid/commission/hold state idempotently only if validation passes.
**Auth**: Public (SSLCOMMERZ browser redirect); payload untrusted — validated server-side.
**Method**: POST (`application/x-www-form-urlencoded` SSLCOMMERZ callback fields such as `status`, `tran_id`, `val_id`, `amount`, `currency`, etc.)
**Response**: `302` redirect to `${CLIENT_ORIGIN}/checkout/success?orderId=<orderId>` when verified (or already verified), or to `${CLIENT_ORIGIN}/checkout/pending?orderId=<orderId>` when validation cannot confirm payment yet; `400 ERR_INVALID_IPN` for unknown/malformed request with no state change. Never trusts callback `status`/`amount` as proof.

#### 19b. POST /api/payments/callback/fail
**Description**: Browser redirect target for `fail_url`. Callback parameters are untrusted and never confirm or change payment status; server may only resolve a safe order reference by `tran_id` for the redirect. The canonical `failed` status is recorded only through validated IPN handling.
**Auth**: Public (SSLCOMMERZ browser redirect); untrusted payload.
**Method**: POST
**Response**: `302` redirect to `${CLIENT_ORIGIN}/checkout/fail?orderId=<orderId>` when a matching server-side order reference exists (otherwise `302` to the client failure page without order details); `400 ERR_INVALID_IPN` if malformed. No payment/order state change, no download access.

#### 19c. POST /api/payments/callback/cancel
**Description**: Browser redirect target for `cancel_url`. Callback parameters are untrusted and never confirm or change payment status; server may only resolve a safe order reference by `tran_id` for the redirect. The canonical `cancelled` status is recorded only through validated IPN handling.
**Auth**: Public (SSLCOMMERZ browser redirect); untrusted payload.
**Method**: POST
**Response**: `302` redirect to `${CLIENT_ORIGIN}/checkout/cancel?orderId=<orderId>` when a matching server-side order reference exists (otherwise `302` to the client cancel page without order details); `400 ERR_INVALID_IPN` if malformed. No payment/order state change, no download access.

### 20. POST /api/payments/ipn
**Description**: SSLCOMMERZ Instant Payment Notification (IPN) endpoint (`ipn_url`), called server-to-server by SSLCOMMERZ. Canonical payment status processing with Order Validation API verification and idempotency. This endpoint is provider-originated, not a client endpoint; client requests cannot mark payments verified and no generic request-body `signature` field is trusted.
**Auth**: Public provider-to-server POST; payload is untrusted input and must pass server-side mapping and Order Validation API checks. No session cookie required (IPN has no customer session).
**Method**: POST (`application/x-www-form-urlencoded`)
**Request Body (SSLCOMMERZ IPN fields)**: `status` (`VALID`, `FAILED`, `CANCELLED`, `EXPIRED`, `UNATTEMPTED`), `tran_id`, `val_id`, `amount`, `currency`, `currency_type`, `bank_tran_id`, `risk_level`, `risk_title`, `verify_sign`, `verify_key`, and related transaction fields. Never trust these fields alone; `risk_level` decisions use the validated Order Validation API response.

**Verification Logic (server-side only)**:
1. Parse form; locate the `payments` attempt by exact server-generated `tranId === tran_id`. Unknown/missing/mismatched attempt → `400 ERR_INVALID_IPN`, no state change. Never resolve ownership from client-supplied body IDs.
2. If the payment/order is already finalized (`payments.status` in `verified`/`refunded`, or order `paid`/`refunded`), return `200` idempotently without downgrading status or re-crediting seller earnings/commission.
3. **`status === 'VALID'`**: require non-empty `val_id`; call SSLCOMMERZ Order Validation API server-side (`GET {SSLCOMMERZ base}/validator/api/validationserverAPI.php` with `val_id`, `store_id`, `store_passwd`, `format=json`).
   - Require validation response `status` ∈ `['VALID', 'VALIDATED']`; reject `INVALID_TRANSACTION` or any error with `400 ERR_INVALID_IPN` and no state change.
   - Validate returned `tran_id` matches `payments.tranId`, returned `val_id` matches request, returned `amount` exactly equals `order.paymentAmount = order.subtotal` after exact decimal-to-poisha normalization, and returned `currency`/`currency_type` is `BDT`. Reject any mismatch with `400 ERR_INVALID_IPN` and no state change.
   - Atomically and idempotently update: `payments.status='verified'`, `payments.providerPaymentId=validated val_id`, `payments.bankTranId=<validated bank_tran_id>`, `payments.providerStatus='VALID'`, `payments.amount=order.paymentAmount`, `payments.currency='BDT'`, `payments.commissionAmount=order.platformCommission` (recorded once, `Math.floor(subtotal × 0.10)`), `payments.riskLevel=<validated 0|1>`, `payments.riskTitle=<validated risk_title>`; `orders.status='paid'`, `order.paymentVerified=true`, `order.paymentAmount=order.total=order.subtotal`.
   - If validated `risk_level === 1`: set `deliveryHold: true` on payment and order; digital downloads remain blocked until admin completes additional verification and calls `POST /api/admin/orders/:id/release-hold`. If `risk_level === 0`: `deliveryHold: false`. A missing/unrecognized risk level is treated conservatively as a hold until verified.
4. **Non-success statuses** (`FAILED`, `CANCELLED`, `EXPIRED`, `UNATTEMPTED`): never mark paid/deliver. For a matching `pending` attempt whose initialized amount/currency match, atomically update only payment attempt: `FAILED → payments.status='failed'`, `CANCELLED → 'cancelled'`, `EXPIRED → 'expired'`, `UNATTEMPTED → 'unattempted'`, with `providerStatus` set to the corresponding raw status. The order remains `pending` (retry allowed with a new payment attempt/`tranId`), no download access; never downgrade an already-verified/paid/refunded order. Unknown statuses → `400 ERR_INVALID_IPN`, no state change.
5. **Idempotency**: duplicate IPN/concurrent delivery for the same `tranId`/`val_id` returns `200` without duplicate commission, seller earnings, hold changes, or status regressions. Unique `tranId` plus partial unique `providerPaymentId` (`val_id`) indexes and atomic conditional updates enforce this. Per-item `commission`/`sellerEarning` were allocated once at order creation using largest-remainder allocation and reconcile with `order.platformCommission`.
6. Refunds remain admin-only via `POST /api/admin/orders/:id/refund`, never through client or callback requests.

**Response (200)**:
```json
{
  "success": true,
  "data": {
    "received": true,
    "orderId": "ObjectId string",
    "paymentStatus": "verified|failed|cancelled|expired|unattempted",
    "deliveryHold": false
  }
}
```
(`deliveryHold` is `true` only for validated risk-hold payments; for non-success statuses no delivery is allowed regardless.)

### 21. GET /api/payments/:orderId
**Description**: Get canonical payment status for an order (used by client result pages after callbacks)
**Auth**: Requires authentication; ownership check: buyer owns the order or admin. Otherwise 403.
**Method**: GET
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "payment": { /* payment object */ }
  }
}
```
**Response (404)**: Payment not found for order

---

## Reviews Module

### 22. POST /api/reviews
**Description**: Create a product review (Buyer only, verified purchase)
**Auth**: Requires authentication, role: 'buyer'
**Method**: POST
**Request Body**:
```json
{
  "productId": "objectId",
  "rating": "number (1-5)",
  "title": "string (optional)",
  "comment": "string"
}
```
**Response (201)**:
```json
{
  "success": true,
  "data": {
    "review": { /* created review object */ }
  }
}
```
**Response (403)**: Buyer hasn't purchased the product — no order exists with `buyerId === req.user.id`, `paymentVerified: true`, `status: 'paid'`, and `items.$elemMatch: { productId }`
**Error (409)**: Duplicate review (unique `productId + buyerId` index)

**Important**: `isVerifiedPurchase` is set to `false` by default in the database; it is verified at read time by checking the paid order lookup, not assumed. `moderationStatus` defaults to `'pending'` and is server-managed (clients cannot set it). Only reviews with `moderationStatus: 'approved'` are publicly visible.

### 23. DELETE /api/reviews/:reviewId
**Description**: Delete a review (Author only, or admin)
**Auth**: Requires authentication; ownership check: author must be buyer who created it (`buyerId === req.user.id`), or role admin. Otherwise 403.
**Method**: DELETE
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "message": "Review deleted successfully"
  }
}
```

### 24. PUT /api/reviews/:reviewId
**Description**: Update a review (Author only, or admin)
**Auth**: Requires authentication; ownership check: author must be buyer who created it (`buyerId === req.user.id`), or role admin. Otherwise 403. `moderationStatus` is server-managed and cannot be set by the client.
**Method**: PUT
**Request Body**:
```json
{
  "rating": "number (1-5, optional)",
  "comment": "string (optional)",
  "title": "string (optional)"
}
```
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "review": { /* updated review object */ }
  }
}
```

### 25. GET /api/products/:id/reviews
**Description**: Get publicly visible reviews for a product with pagination
**Auth**: Public
**Method**: GET
**Query Parameters**:
- `page` (default: 1)
- `limit` (default: 10, max: 50)
- `rating` (optional): filter by rating value (1-5)

**Visibility Rule**: This public endpoint returns only reviews with `moderationStatus: 'approved'`. Pending and rejected reviews are never returned publicly; admins use `GET /api/admin/reviews?moderationStatus=...` to review the moderation queue.

**Response (200)**:
```json
{
  "success": true,
  "data": {
    "reviews": [/* approved review objects */],
    "meta": { "page": 1, "limit": 10, "total": 0, "totalPages": 0 }
  }
}
```
`isVerifiedPurchase` is computed at read time from paid order records.

### 26. POST /api/admin/reviews/:reviewId/moderate
**Description**: Admin moderation action on a review (`moderationStatus` is the only review moderation field)
**Auth**: Requires authentication, role: 'admin'
**Method**: POST
**Request Body**:
```json
{
  "moderationStatus": "approved|rejected",
  "moderationReason": "string (optional)"
}
```
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "review": { /* moderated review object with moderationStatus and moderationReason */ }
  }
}
```
**Note**: Admin moderation queue: `GET /api/admin/reviews?moderationStatus=pending|approved|rejected&page=&limit=` (admin only, paginated). Deleting reviews is handled by `DELETE /api/reviews/:reviewId` (author or admin).

---

## Category Module

### 27. GET /api/categories
**Description**: List all categories
**Auth**: Public (no auth required)
**Method**: GET
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "categories": [/* category objects */]
  }
}
```

### 28. GET /api/categories/:slug
**Description**: Get single category by slug
**Auth**: Public
**Method**: GET
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "category": { /* full category object */ }
  }
}
```

---

## AI Recommendations Module

### 29. GET /api/products/recommendations
**Description**: AI-powered product recommendations for authenticated buyer
**Auth**: Requires authentication, role: 'buyer'
**Method**: GET
**Query Parameters**:
- `limit` (default: 5, max: 10)
- `category` (optional): filter by category slug

**Response (200)**:
```json
{
  "success": true,
  "data": {
    "recommendations": [
      {
        "id": "string",
        "title": "string",
        "price": number,
        "fileType": "string",
        "reason": "string (e.g., 'Similar to your purchase', 'Highly rated in your preferred category')"
      }
    ]
  }
}
```
**AI Provider Configuration**: OpenAI API called only from the Express backend through server-only environment variables `OPENAI_API_KEY` and `OPENAI_MODEL` (model configurable); API key never exposed to frontend; no AI calls during Phase 1.
**Product Context**: Category, price range, tags, recent order history, review ratings
**Error (503)**: OpenAI API unavailable - fallback to trending products

---

## Dashboard Module

### 30. GET /api/dashboard/stats
**Description**: Get dashboard statistics using MongoDB aggregation
**Auth**: Requires authentication, role: 'admin'
**Method**: GET
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "totalUsers": number,
    "totalSellers": number,
    "totalBuyers": number,
    "totalProducts": number,
    "totalOrders": number,
    "totalRevenue": number (poisha, sum of paid order totals = subtotals),
    "totalCommission": number (poisha, sum of paid orders' platformCommission = Math.floor(subtotal × 0.10)),
    "recentOrders": number (last 30 days),
    "topProducts": [
      {
        "id": "string",
        "title": "string",
        "sales": number,
        "revenue": number (poisha)
      }
    ]
  }
}
```

### 31. GET /api/dashboard/seller-stats
**Description**: Get seller's dashboard statistics
**Auth**: Requires authentication, role: 'seller'
**Method**: GET
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "totalSales": number,              // count of order items where item.sellerId matches seller
    "totalRevenue": number (poisha, sum of item.sellerEarning from seller's paid items),
    "totalCommission": number (poisha, sum of item.commission / platform share from seller's paid items),
    "totalOrders": number,
    "topProducts": [
      {
        "productId": "string",
        "title": "string",
        "sales": number,
        "revenue": number (poisha)
      }
    ],
    "pendingOrders": number,
    "paidOrders": number
  }
}
```

### 32. GET /api/dashboard/buyer-stats
**Description**: Get buyer's dashboard statistics
**Auth**: Requires authentication, role: 'buyer'
**Method**: GET
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "totalSpent": number (poisha),
    "totalOrders": number,
    "averageOrderValue": number (poisha),
    "reviewCount": number,
    "wishlistCount": number,
    "recentOrders": [
      {
        "orderId": "string",
        "productTitle": "string",
        "amount": number (poisha),
        "status": "string"
      }
    ]
  }
}
```

---

## Role Permission Summary (Complete)

| Endpoint | Public | Buyer | Seller (approved) | Admin |
|----------|--------|-------|-------------------|-------|
| `/api/health` | ✓ | ✓ | ✓ | ✓ |
| `/api/auth/signup` | ✓ | — | — | — |
| `/api/auth/login` | ✓ | — | — | — |
| `/api/auth/logout` | ✗ | ✓ | ✓ | ✓ |
| `/api/auth/me` | ✗ | ✓ | ✓ | ✓ |
| `/api/auth/profile` | ✗ | ✓ | ✓ | ✓ |
| `/api/seller-apply` | ✗ | ✓ | ✗ | ✗ |
| `/api/seller-application` | ✗ | ✓ (own) | ✗ | ✓ (all) |
| `/api/products` | ✓ | ✓ (approved + active only) | ✓ (own approved) | ✓ |
| `/api/products/:id` | ✓ | ✓ (approved + active) | ✓ (own approved) | ✓ |
| `/api/products` (create) | ✗ | ✗ | ✓ (approved seller only) | ✗ |
| `/api/products/:id` (update) | ✗ | ✗ | ✓ (owner only) | ✗ |
| `/api/cart` (add) | ✗ | ✓ (own cart) | ✗ | ✗ |
| `/api/cart` (get) | ✗ | ✓ (own cart) | ✗ | ✗ |
| `/api/orders` (create from cart) | ✗ | ✓ (own cart) | ✗ | ✗ |
| `/api/orders` (list own) | ✗ | ✓ (own orders) | ✓ (orders containing own items) | ✓ (all via admin endpoint) |
| `/api/payments/initialize` | ✗ | ✓ (own order) | ✗ | ✗ |
| `/api/payments/callback/success` | ✓ (browser redirect; untrusted; Order Validation API verified) | ✗ | ✗ | ✗ |
| `/api/payments/callback/fail` | ✓ (browser redirect; untrusted; never confirms payment) | ✗ | ✗ | ✗ |
| `/api/payments/callback/cancel` | ✓ (browser redirect; untrusted; never confirms payment) | ✗ | ✗ | ✗ |
| `/api/payments/ipn` | ✓ (provider-to-server IPN; Order Validation API + idempotent) | ✗ | ✗ | ✗ |
| `/api/reviews` (create) | ✗ | ✓ (verified purchase only) | ✗ | ✗ |
| `/api/reviews/:reviewId` (delete/update) | ✗ | Author only | ✗ | Admin |
| `/api/products/:id/reviews` | ✓ (approved only) | ✓ | ✓ | ✓ |
| `/api/admin/reviews/:reviewId/moderate` | ✗ | ✗ | ✗ | ✓ |
| `/api/dashboard/stats` | ✗ | ✗ | ✗ | ✓ |
| `/api/dashboard/seller-stats` | ✗ | ✗ | ✓ (own data only) | ✗ |
| `/api/dashboard/buyer-stats` | ✗ | ✓ (own data only) | ✗ | ✗ |
| `/api/categories` | ✓ | ✓ | ✓ | ✓ |
| `/api/products/recommendations` | ✗ | ✓ | ✗ | ✗ |
| `/api/admin/reviews` | ✗ | ✗ | ✗ | ✓ |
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
| `/api/admin/orders/:id/release-hold` | ✗ | ✗ | ✗ | ✓ |
| `/api/admin/payments` | ✗ | ✗ | ✗ | ✓ |
| `/api/downloads/history` | ✗ | ✓ (own verified purchases, not on delivery hold) | ✗ | ✗ |
| `/api/downloads/:productId` | ✗ | ✓ (verified purchase only, not on delivery hold) | ✗ | ✗ |

---

## Error Responses (Consistent Across All Endpoints)

Every error uses `{ "success": false, "error": "...", "code": "ERR_..." }` with the appropriate HTTP status. Endpoint-specific errors are also listed in each endpoint section.

| Status | Code example | When returned |
|--------|--------------|---------------|
| 400 | `ERR_VALIDATION` / `ERR_INVALID_IPN` | Validation failure, malformed request, unknown/mismatched SSLCOMMERZ `tran_id`, failed Order Validation API check (`INVALID_TRANSACTION`, amount/currency mismatch), invalid callback/IPN |
| 401 | `ERR_UNAUTHORIZED` | Missing/invalid auth cookie, blocked account |
| 403 | `ERR_FORBIDDEN` | Role insufficient, ownership check failed, unapproved seller, unverified purchase |
| 404 | `ERR_NOT_FOUND` | Product, order, user, category, or review not found |
| 409 | `ERR_CONFLICT` | Duplicate email or duplicate review (`productId + buyerId` unique index) |
| 422 | `ERR_UNPROCESSABLE` | Zod/business-rule validation failure |
| 429 | `ERR_RATE_LIMIT` | Rate limit exceeded (auth/payment endpoints) |
| 500 | `ERR_INTERNAL` | Unexpected server error (generic message; no stack trace to production users) |
| 503 | `ERR_SERVICE_UNAVAILABLE` / `ERR_PAYMENT_GATEWAY_UNAVAILABLE` | OpenAI API unavailable (fallback to trending products), SSLCOMMERZ Session API unavailable/failed, maintenance |

---

## Admin-Only Modules

### 33. Admin Seller Application Management
- **GET /api/admin/seller-applications**: List all seller applications with `page`, `limit`, optional `status` filter (`pending|approved|rejected`). Response includes `data.meta`.
- **POST /api/admin/seller-applications/:id/approve**: Approve seller application, update user: `{ role: 'seller', sellerApplication: 'approved' }`
- **POST /api/admin/seller-applications/:id/reject**: Reject seller application, update user: `{ sellerApplication: 'rejected', sellerApplicationRejectionReason: "..." }`
- **Auth**: All endpoints require authentication, role: `admin`.

### 34. Admin User Management
- **GET /api/admin/users**: List all users with pagination (`page`, `limit`) and filtering by `role`, `isBlocked`.
- **POST /api/admin/users/:id/block**: Block buyer/seller user, update: `{ isBlocked: true, blockedAt: new Date(), blockedReason: "..." }`
- **POST /api/admin/users/:id/unblock**: Unblock user, update: `{ isBlocked: false, blockedAt: null, blockedReason: null }`
- **Auth**: All endpoints require authentication, role: `admin`.
- **Important**: Block/unblock applies to buyer/seller accounts; protect admin accounts (including the active admin) from being blocked. No endpoint allows role demotion or client-selected roles.

### 35. Admin Product Moderation
- **POST /api/admin/products/:id/approve**: Set product `status: 'approved'`, visible in public listings (when `isActive: true`)
- **POST /api/admin/products/:id/reject**: Set product `status: 'rejected'`, store `rejectionReason`, remove from catalog
- **POST /api/admin/products/:id/archive**: Set product `status: 'archived'`, temporarily hide
- **Auth**: All endpoints require authentication, role: `admin`.

### 36. Admin Order Management
- **GET /api/admin/orders**: List all orders with pagination (`page`, `limit`) and filtering (`status`, `buyerId`, `sellerId` via items)
- **POST /api/admin/orders/:id/refund**: Process refund, update: `{ order.status: 'refunded', payments.status: 'refunded' }`
- **POST /api/admin/orders/:id/release-hold**: After additional verification of a `risk_level = 1` SSLCOMMERZ payment, clear `orders.deliveryHold` and related payment `deliveryHold` (record `orders.deliveryHoldReleasedBy` = admin ID and `orders.deliveryHoldReleasedAt`). Only valid for paid orders currently on hold; idempotent; does not change payment/order paid status. While held, digital download endpoints return 403.
- **Auth**: All endpoints require authentication, role: `admin`.
- **Important**: Refunds are Admin-only. Sellers and buyers must never process refunds. Risk-hold release requires admin additional verification (e.g., collecting customer verification documents per SSLCOMMERZ guidance) and is never automatic from client requests.

### 37. Admin Payment Management
- **GET /api/admin/payments**: List all payments with pagination (`page`, `limit`) and filtering (`status` including `pending|verified|failed|cancelled|expired|unattempted|refunded`, `provider`, `orderId`, `riskLevel`, `deliveryHold`)
- **Auth**: Requires authentication, role: `admin`.
- **Important**: Payment confirmation happens only through `POST /api/payments/ipn` (or success callback reconciliation) using SSLCOMMERZ Order Validation API validation; callbacks are untrusted browser redirects and never confirm payment by themselves. Never allow a client to mark a payment as verified.

### 38. Admin Review Moderation Queue
- **GET /api/admin/reviews**: List reviews with pagination (`page`, `limit`) and filtering by `moderationStatus` (`pending|approved|rejected`), `productId`.
- **POST /api/admin/reviews/:reviewId/moderate**: Approve/reject a review (see endpoint 26; sets `moderationStatus` and optional `moderationReason`).
- **Auth**: Requires authentication, role: `admin`.
- **Important**: `moderationStatus` is the only review moderation field. Public product review listings show approved reviews only.

### 39. Downloads Module (Buyer)
- **File storage**: private AWS S3 bucket (no public access); `fileId` stores the S3 object key and is never exposed publicly. Short-lived AWS S3 presigned URLs are generated server-side only after verified purchase and ownership checks. File upload/download are not implemented in Phase 1.
- **GET /api/downloads/history**: Buyer's purchase/download history with pagination (`page`, `limit`).
  - Lists the authenticated buyer's orders with verified purchases (`paymentVerified: true`, `status: 'paid'`, and not `deliveryHold: true`)
  - Includes short-lived presigned download URLs (or download references) for previously purchased products; no public links
  - Never exposes raw `fileId` (S3 object key), storage keys, credentials, or permanent URLs
- **GET /api/downloads/:productId**: Download access for a purchased digital product
  - **Auth**: Requires authentication, role: `buyer`; ownership/enforcement check on server
  - Verifies a paid order exists for the authenticated buyer: `buyerId === req.user.id`, `paymentVerified: true`, `status: 'paid'`, `deliveryHold !== true`, and `items.$elemMatch: { productId }`; product must also be `status: 'approved'`
  - Risk hold: if `orders.deliveryHold: true` (validated SSLCOMMERZ `risk_level = 1` pending admin verification), return 403 and do not generate a presigned URL until `POST /api/admin/orders/:id/release-hold` clears it
  - Returns a short-lived AWS S3 presigned download URL after all checks pass (no public bucket access)
  - **Error (403)**: No verified purchase / ownership check failed / delivery on risk hold
  - **Error (404)**: Product not found

### 40. Complete Dashboard Statistics
- **Admin**: `GET /api/dashboard/stats` — all users, sellers, buyers, products, orders, revenue (paid subtotals), platform commission, recent orders, top products (MongoDB aggregation across all 6 collections)
- **Seller**: `GET /api/dashboard/seller-stats` — own sales, revenue (`Σ item.sellerEarning`), totalCommission (`Σ item.commission`), top products, order statuses (filtered by `item.sellerId === req.user.id`; seller must be approved)
- **Buyer**: `GET /api/dashboard/buyer-stats` — own total spent, order count, average order value, review count, wishlist count, recent orders (filtered by `buyerId === req.user.id`)

---

### 41. GET /api/health
**Description**: Basic infrastructure health check (implemented in Phase 1)
**Auth**: Public
**Method**: GET
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "status": "ok",
    "database": "connected|disconnected|not_configured"
  }
}
```
**Note**: `database` truthfully reports MongoDB connection state (`not_configured` if `MONGODB_URI` is absent, `disconnected` if connection failed, `connected` after successful connection). The server does not claim a database connection when credentials are unavailable.

---

## Cross-document Consistency Verification

| Verification Point | Status |
|-------------------|--------|
| Product status: pending default, not approved; public listing requires `status: 'approved'` AND `isActive: true` | ✓ Consistent |
| Multi-vendor orders: `items[].sellerId` only, no `orders.sellerId` | ✓ Consistent |
| Better Auth: 6 application collections + `users` mapped via top-level `modelName`; DB-backed default sessions in `sessions` via `mongodbAdapter(db)`; no `storeSessionInDatabase`; HttpOnly cookie verified per request; string user IDs; scrypt default; server-controlled `additionalFields` role default `buyer` (`input: false`) | ✓ Consistent |
| Seller application: `null` default, then pending/approved/rejected; role change admin-only | ✓ Consistent |
| Cart: `type: 'cart'` + `status: 'draft'` within orders collection; total = subtotal; commission at checkout | ✓ Consistent |
| Checkout: one-page checkout combining cart review, server-derived order summary, and payment initiation; no multi-step flow; Phase 4 implementation | ✓ Consistent |
| Payment formula: `subtotal`, `platformCommission = Math.floor(subtotal × 0.10)`, `sellerNetEarning = subtotal − platformCommission`, `total = subtotal`, `paymentAmount = total`; currency BDT stored as integer poisha | ✓ Consistent |
| Commission allocation: largest-remainder with deterministic tie-breaker; per-item allocations reconcile with order commission | ✓ Consistent |
| SSLCOMMERZ payments: Hosted Payment Page via Session API (sandbox first), Success/Fail/Cancel callback URLs (untrusted), `/api/payments/ipn`, Order Validation API status/ID/amount/currency validation, idempotent processing, statuses VALID/FAILED/CANCELLED/EXPIRED/UNATTEMPTED, risk_level=1 delivery hold until admin release, no duplicate earnings/commission | ✓ Consistent |
| Refunds: admin-only | ✓ Consistent |
| Reviews: `moderationStatus` enum only; `isVerifiedPurchase: false` default verified via paid order lookup; public approved only | ✓ Consistent |
| Product edits may require re-approval status → pending | ✓ Consistent |
| AI: OpenAI API called only from Express backend; `OPENAI_API_KEY`/`OPENAI_MODEL` server-only; no key in client; no AI calls in Phase 1 | ✓ Consistent |
| Storage: private AWS S3 bucket; `fileId` = S3 object key; short-lived presigned URLs only after server-side verified purchase/ownership check; no public access; no upload/download in Phase 1 | ✓ Consistent |
| Download endpoints require verified purchase ownership and no delivery hold | ✓ Consistent |
| All endpoints use `/api/` prefix | ✓ Consistent |
| Phase 1 infrastructure implemented; Phase 2+ business features not yet implemented | ✓ Confirmed |
| All mandatory requirements preserved | ✓ Confirmed |
| All `[ ]` requirement checklist items remain unchecked (no requirement feature marked complete) | ✓ Confirmed |

---