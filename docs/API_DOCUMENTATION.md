# API DOCUMENTATION – PixelMart

## Overview
RESTful API built with Express.js, grouped by module. All endpoints follow consistent patterns and error handling.

**Base URL**: `https://api.pixelmart.com` (or `http://localhost:5000` in development). Every endpoint path is prefixed with `/api/`.

**Authentication**: JWT via HttpOnly cookie. Better Auth middleware attaches `req.user` to authenticated requests.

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
**Note**: Sets HttpOnly cookie with JWT token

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
**Auth**: Requires authentication (JWT cookie)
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
- `minPrice` (minimum price in cents)
- `maxPrice` (maximum price in cents)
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
  "price": "number (cents)",
  "discountPrice": "number (cents, optional; null = no discount)",
  "categoryId": "ObjectId string",
  "fileType": "enum ['pdf', 'mp3', 'mp4', 'zip', 'docx', 'other']",
  "tags": ["string"]
}
```
**Form Fields**:
- `file`: digital product file (uploaded to private storage; server stores `fileId`, `fileOriginalName`, and `fileSize` metadata — never expose raw path/URL)
- `thumbnailImage`: optional thumbnail upload (server stores `thumbnailImageId`)
- `previewImages`: optional multiple preview image uploads (server stores `previewImageIds`)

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
          "price": number,     // price snapshot in cents at add-time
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
          "price": number,             // Price snapshot at checkout (cents)
          "quantity": number,
          "commission": number,        // Per-item commission allocated by largest-remainder
          "sellerEarning": number      // Per-item seller net earning = item subtotal − item commission
        }
      ],
      "subtotal": number,          // Sum of all item price × quantity (cents)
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

### 18. POST /api/payments/initialize
**Description**: Initialize payment with Stripe or SSLCommerz (backend-only)
**Auth**: Requires authentication, role: 'buyer'; ownership check confirms `orderId` belongs to the authenticated buyer and order is in `pending` state
**Method**: POST
**Request Body**:
```json
{
  "orderId": "ObjectId string",
  "provider": "enum ['stripe', 'sslcommerz']"
}
```
The amount is always derived server-side from the order (`paymentAmount = order.total = order.subtotal`). Client-supplied amounts, commission, or payment status are rejected/ignored.
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "paymentUrl": "string (provider-specific redirect URL)",
    "providerPaymentId": "string (provider transaction/session reference)",
    "clientSecret": "string (optional, provider-specific)"
  }
}
```
**Note**: Payment gateway choice (Stripe vs SSLCommerz) is a pending decision; provider-specific response fields apply only when that provider is selected. Buyer is redirected to the provider page to complete payment.

### 19. POST /api/payments/verify
**Description**: Provider webhook endpoint that verifies payment status server-side (Stripe or SSLCommerz). This endpoint is called by the payment provider, not by the client; client requests cannot mark payments as verified.
**Auth**: Public webhook (provider-originated). Requests are authenticated by the provider's official signature/IPN verification mechanism — never by a generic request-body `signature` field.
**Method**: POST
**Provider Signature Verification (official mechanisms)**:
- **Stripe (if selected)**: Use the raw request body and verify the `Stripe-Signature` HTTP header with the official Stripe SDK and webhook signing secret (`STRIPE_WEBHOOK_SECRET`). Reject invalid signatures with 400.
- **SSLCommerz (if selected)**: Validate the IPN using SSLCommerz's official server-side validation API and store credentials (e.g., `verify_sign`/`verify_key` validation); verify transaction ID, amount, and currency. Reject invalid IPN with 400.

**Request Body**: Provider-specific payload (Stripe event object or SSLCommerz IPN form fields). Do not define or trust a generic `signature`, `orderId`, or `status` request-body schema for marking payments verified. The server extracts and validates the provider transaction ID, order/payment reference, amount, currency, and new status from the verified provider payload.
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "received": true,
    "orderId": "ObjectId string",
    "paymentStatus": "verified|failed|cancelled"
  }
}
```
**Idempotency**: Processing is idempotent by provider transaction/event ID (`payments.providerPaymentId` has a partial unique index with `$exists: true`). Repeating the same verified webhook or receiving a duplicate event returns 200 without changing data twice. Duplicate processing cannot create duplicate seller earnings or commission.

**Verification Logic (server-side only)**:
1. Verify the webhook signature/IPN using the provider's official mechanism; invalid signature/IPN → 400, no state change.
2. Validate the provider transaction ID belongs to an initialized payment/order and validate amount/currency match `order.subtotal` and `payments.currency`; reject unknown/mismatched transactions.
3. Idempotently update the existing payment/order only if not already finalized:
   - On success: `payments.status = 'verified'`, `payments.providerPaymentId = <validated provider transaction ID>`, `payments.amount = order.subtotal`, `payments.commissionAmount = order.platformCommission` (calculated once as `Math.floor(order.subtotal × 0.10)`); `order.status = 'paid'`, `order.paymentVerified = true`, `order.paymentAmount = order.subtotal` (`= order.total`).
   - On failed: `payments.status = 'failed'`; order remains in its current state; no download access.
   - On cancelled: `payments.status = 'cancelled'`; order/cart state is preserved; no download access.
4. Do not downgrade an already-`paid` order or re-credit earnings/commission on duplicate or late webhooks. Per-item `commission`/`sellerEarning` were allocated once at order creation using the largest-remainder method and reconcile with `order.platformCommission`.
5. Refunds are processed only through the admin-only refund endpoint, never by client requests.

### 20. GET /api/payments/:orderId
**Description**: Get payment status for an order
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

### 21. POST /api/reviews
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

### 22. DELETE /api/reviews/:reviewId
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

### 23. PUT /api/reviews/:reviewId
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

### 24. GET /api/products/:id/reviews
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

### 25. POST /api/admin/reviews/:reviewId/moderate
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

### 26. GET /api/categories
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

### 27. GET /api/categories/:slug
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

### 28. GET /api/products/recommendations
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
**AI Provider Configuration**: Through environment variables (OPENAI_API_KEY, etc.)
**Product Context**: Category, price range, tags, recent order history, review ratings
**Error (503)**: AI provider unavailable - fallback to trending products

---

## Dashboard Module

### 29. GET /api/dashboard/stats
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
    "totalRevenue": number (cents, sum of paid order totals = subtotals),
    "totalCommission": number (cents, sum of paid orders' platformCommission = Math.floor(subtotal × 0.10)),
    "recentOrders": number (last 30 days),
    "topProducts": [
      {
        "id": "string",
        "title": "string",
        "sales": number,
        "revenue": number (cents)
      }
    ]
  }
}
```

### 30. GET /api/dashboard/seller-stats
**Description**: Get seller's dashboard statistics
**Auth**: Requires authentication, role: 'seller'
**Method**: GET
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "totalSales": number,              // count of order items where item.sellerId matches seller
    "totalRevenue": number (cents, sum of item.sellerEarning from seller's paid items),  
    "totalCommission": number (cents, sum of item.commission / platform share from seller's paid items),
    "totalOrders": number,
    "topProducts": [
      {
        "productId": "string",
        "title": "string",
        "sales": number,
        "revenue": number (cents)
      }
    ],
    "pendingOrders": number,
    "paidOrders": number
  }
}
```

### 31. GET /api/dashboard/buyer-stats
**Description**: Get buyer's dashboard statistics
**Auth**: Requires authentication, role: 'buyer'
**Method**: GET
**Response (200)**:
```json
{
  "success": true,
  "data": {
    "totalSpent": number (cents),
    "totalOrders": number,
    "averageOrderValue": number (cents),
    "reviewCount": number,
    "wishlistCount": number,
    "recentOrders": [
      {
        "orderId": "string",
        "productTitle": "string",
        "amount": number (cents),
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
| `/api/payments/verify` | ✓ (provider webhook, signature/IPN verified) | ✗ | ✗ | ✗ |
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
| `/api/admin/payments` | ✗ | ✗ | ✗ | ✓ |
| `/api/downloads/history` | ✗ | ✓ (own verified purchases) | ✗ | ✗ |
| `/api/downloads/:productId` | ✗ | ✓ (verified purchase only) | ✗ | ✗ |

---

## Error Responses (Consistent Across All Endpoints)

Every error uses `{ "success": false, "error": "...", "code": "ERR_..." }` with the appropriate HTTP status. Endpoint-specific errors are also listed in each endpoint section.

| Status | Code example | When returned |
|--------|--------------|---------------|
| 400 | `ERR_VALIDATION` / `ERR_INVALID_SIGNATURE` | Validation failure, malformed request, invalid webhook signature/IPN |
| 401 | `ERR_UNAUTHORIZED` | Missing/invalid auth cookie, blocked account |
| 403 | `ERR_FORBIDDEN` | Role insufficient, ownership check failed, unapproved seller, unverified purchase |
| 404 | `ERR_NOT_FOUND` | Product, order, user, category, or review not found |
| 409 | `ERR_CONFLICT` | Duplicate email or duplicate review (`productId + buyerId` unique index) |
| 422 | `ERR_UNPROCESSABLE` | Zod/business-rule validation failure |
| 429 | `ERR_RATE_LIMIT` | Rate limit exceeded (auth/payment endpoints) |
| 500 | `ERR_INTERNAL` | Unexpected server error (generic message; no stack trace to production users) |
| 503 | `ERR_SERVICE_UNAVAILABLE` | AI provider unavailable (fallback to trending products), maintenance |

---

## Admin-Only Modules

### 32. Admin Seller Application Management
- **GET /api/admin/seller-applications**: List all seller applications with `page`, `limit`, optional `status` filter (`pending|approved|rejected`). Response includes `data.meta`.
- **POST /api/admin/seller-applications/:id/approve**: Approve seller application, update user: `{ role: 'seller', sellerApplication: 'approved' }`
- **POST /api/admin/seller-applications/:id/reject**: Reject seller application, update user: `{ sellerApplication: 'rejected', sellerApplicationRejectionReason: "..." }`
- **Auth**: All endpoints require authentication, role: `admin`.

### 33. Admin User Management
- **GET /api/admin/users**: List all users with pagination (`page`, `limit`) and filtering by `role`, `isBlocked`.
- **POST /api/admin/users/:id/block**: Block buyer/seller user, update: `{ isBlocked: true, blockedAt: new Date(), blockedReason: "..." }`
- **POST /api/admin/users/:id/unblock**: Unblock user, update: `{ isBlocked: false, blockedAt: null, blockedReason: null }`
- **Auth**: All endpoints require authentication, role: `admin`.
- **Important**: Block/unblock applies to buyer/seller accounts; protect admin accounts (including the active admin) from being blocked. No endpoint allows role demotion or client-selected roles.

### 34. Admin Product Moderation
- **POST /api/admin/products/:id/approve**: Set product `status: 'approved'`, visible in public listings (when `isActive: true`)
- **POST /api/admin/products/:id/reject**: Set product `status: 'rejected'`, store `rejectionReason`, remove from catalog
- **POST /api/admin/products/:id/archive**: Set product `status: 'archived'`, temporarily hide
- **Auth**: All endpoints require authentication, role: `admin`.

### 35. Admin Order Management
- **GET /api/admin/orders**: List all orders with pagination (`page`, `limit`) and filtering (`status`, `buyerId`, `sellerId` via items)
- **POST /api/admin/orders/:id/refund**: Process refund, update: `{ order.status: 'refunded', payments.status: 'refunded' }`
- **Auth**: All endpoints require authentication, role: `admin`.
- **Important**: Refunds are Admin-only. Sellers and buyers must never process refunds.

### 36. Admin Payment Management
- **GET /api/admin/payments**: List all payments with pagination (`page`, `limit`) and filtering (`status`, `provider`, `orderId`)
- **Auth**: Requires authentication, role: `admin`.
- **Important**: Payment verification happens via the provider webhook (`POST /api/payments/verify`) only. Never allow a client to mark a payment as verified.

### 37. Admin Review Moderation Queue
- **GET /api/admin/reviews**: List reviews with pagination (`page`, `limit`) and filtering by `moderationStatus` (`pending|approved|rejected`), `productId`.
- **POST /api/admin/reviews/:reviewId/moderate**: Approve/reject a review (see endpoint 25; sets `moderationStatus` and optional `moderationReason`).
- **Auth**: Requires authentication, role: `admin`.
- **Important**: `moderationStatus` is the only review moderation field. Public product review listings show approved reviews only.

### 38. Downloads Module (Buyer)
- **GET /api/downloads/history**: Buyer's purchase/download history with pagination (`page`, `limit`).
  - Lists the authenticated buyer's orders with verified purchases (`paymentVerified: true`, `status: 'paid'`)
  - Includes signed, time-limited download URLs (or download references) for previously purchased products
  - Never exposes raw `fileId`, storage keys, or permanent URLs
- **GET /api/downloads/:productId**: Download access for a purchased digital product
  - **Auth**: Requires authentication, role: `buyer`; ownership/enforcement check on server
  - Verifies a paid order exists for the authenticated buyer: `buyerId === req.user.id`, `paymentVerified: true`, `status: 'paid'`, and `items.$elemMatch: { productId }`; product must also be `status: 'approved'`
  - Returns a signed, time-limited download URL (or streams the file) after all checks pass
  - **Error (403)**: No verified purchase / ownership check failed
  - **Error (404)**: Product not found

### 39. Complete Dashboard Statistics
- **Admin**: `GET /api/dashboard/stats` — all users, sellers, buyers, products, orders, revenue (paid subtotals), platform commission, recent orders, top products (MongoDB aggregation across all 6 collections)
- **Seller**: `GET /api/dashboard/seller-stats` — own sales, revenue (`Σ item.sellerEarning`), totalCommission (`Σ item.commission`), top products, order statuses (filtered by `item.sellerId === req.user.id`; seller must be approved)
- **Buyer**: `GET /api/dashboard/buyer-stats` — own total spent, order count, average order value, review count, wishlist count, recent orders (filtered by `buyerId === req.user.id`)

---

## Cross-document Consistency Verification

| Verification Point | Status |
|-------------------|--------|
| Product status: pending default, not approved; public listing requires `status: 'approved'` AND `isActive: true` | ✓ Consistent |
| Multi-vendor orders: `items[].sellerId` only, no `orders.sellerId` | ✓ Consistent |
| Better Auth: 6 application collections + `users` mapped via top-level `modelName`; scrypt default | ✓ Consistent |
| Seller application: `null` default, then pending/approved/rejected; role change admin-only | ✓ Consistent |
| Cart: `type: 'cart'` + `status: 'draft'` within orders collection; total = subtotal; commission at checkout | ✓ Consistent |
| Payment formula: `subtotal`, `platformCommission = Math.floor(subtotal × 0.10)`, `sellerNetEarning = subtotal − platformCommission`, `total = subtotal`, `paymentAmount = total` | ✓ Consistent |
| Commission allocation: largest-remainder with deterministic tie-breaker; per-item allocations reconcile with order commission | ✓ Consistent |
| Payment verification: server-side provider webhook signature/IPN verification, idempotent, validates provider transaction IDs, no duplicate earnings/commission | ✓ Consistent |
| Refunds: admin-only | ✓ Consistent |
| Reviews: `moderationStatus` enum only; `isVerifiedPurchase: false` default verified via paid order lookup; public approved only | ✓ Consistent |
| Product edits may require re-approval status → pending | ✓ Consistent |
| Download endpoints require verified purchase ownership | ✓ Consistent |
| All endpoints use `/api/` prefix | ✓ Consistent |
| No application code written | ✓ Confirmed |
| All mandatory requirements preserved | ✓ Confirmed |
| All `[ ]` items remain unchecked (planning only) | ✓ Confirmed |

---