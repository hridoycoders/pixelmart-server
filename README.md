# PixelMart Server

Backend repository for the PixelMart digital product marketplace.

**Current status:** the marketplace backend is implemented through Phase 6 - authentication and RBAC, products, cart and orders, SSLCOMMERZ payment integration (initiation, validation, callbacks/IPN, idempotent finalization), secure downloads, seller dashboards, AI recommendations, reviews, seller applications and admin management. Real gateway/S3/AI integration remains pending credentials (see the final report).

> **Verification status:** Real MongoDB connectivity and database-backed Better Auth flows require a valid test `MONGODB_URI` (and `BETTER_AUTH_SECRET`). Without one, the server truthfully reports `database: "not_configured"` or `"disconnected"` and auth-protected endpoints are unavailable.

## Implemented Features

- **Authentication**: Better Auth mounted at `/api/auth` (signup, login, logout, session), role-based guards (`buyer`/`seller`/`admin`), blocked-user enforcement, ownership checks.
- **Products**: seller CRUD (pending approval), admin approval/rejection/suspension, public search/filter/sort/pagination.
- **Cart & Orders**: buyer cart, multi-vendor order creation with largest-remainder commission allocation, immutable price snapshots.
- **Payments**: SSLCOMMERZ hosted checkout initiation, Order Validation API verification, success/failure/cancel callbacks, IPN, idempotent finalization inside MongoDB transactions.
- **Downloads**: buyer-authorized short-lived (≤300 s) presigned S3 URLs for paid order items.
- **Seller tools**: sales/earnings/overview/product performance/reviews dashboard, secure presigned product uploads.
- **Reviews**: verified-buyer reviews with moderated visibility and required moderation reasons.
- **Seller applications**: buyer applications with admin approval that promotes the account role server-side.
- **Admin**: user management (search/filter/block), restricted role management, read-only payment inspection, seller-application and review moderation.
- **AI**: OpenAI-compatible recommendation service (backend-only key) with prompt-injection defenses and strict output validation.

## Technology Stack

- **Runtime**: Node.js (`>=20.19.0`) with JavaScript ES Modules
- **Framework**: Express.js 5 (modular structure, centralized error handling, 404 handling)
- **Database**: MongoDB with Mongoose ODM
- **Authentication**: Better Auth with the official `@better-auth/mongo-adapter`
- **Storage**: AWS S3 SDK v3 (private bucket, presigned URLs only)
- **Payments**: SSLCOMMERZ Hosted Payment Page (BDT, integer poisha)
- **AI**: OpenAI-compatible Chat Completions via server-side `fetch`
- **Security middleware**: Helmet, CORS allowlist with credentials, JSON/form parsing
- **Configuration**: `dotenv` with `.env.example` placeholders (no secrets committed)

## Architecture Documentation

The central architecture documentation is maintained in this repository under [`docs/`](./docs):

- [PROJECT_ARCHITECTURE.md](./docs/PROJECT_ARCHITECTURE.md) — Full system architecture
- [DATABASE_SCHEMA.md](./docs/DATABASE_SCHEMA.md) — MongoDB collection schemas (6 application collections)
- [API_DOCUMENTATION.md](./docs/API_DOCUMENTATION.md) — API reference
- [DEVELOPMENT_ROADMAP.md](./docs/DEVELOPMENT_ROADMAP.md) — Implementation roadmap
- [REQUIREMENT_CHECKLIST.md](./docs/REQUIREMENT_CHECKLIST.md) — Assignment requirements checklist
- [FINAL_REPORT.md](./docs/FINAL_REPORT.md) — Audit and Phase 1 report

The root documentation folder is not a separate Git repository; `docs/` in this Server repository is the central location. The Client README links to these files.

## Final Architecture Decisions

- **Authentication**: Better Auth + MongoDB adapter (`mongodbAdapter(db)`), database-backed sessions using the supported default behavior persisted in `sessions`, session referenced by an HttpOnly cookie and verified against the DB per request (no unsupported `storeSessionInDatabase` option). String user IDs; default scrypt password hashing. Roles: `buyer`, `seller`, `admin`; default `buyer`; role changes are server-controlled (`additionalFields` with `input: false`); seller role only after admin approval.
- **Payment**: SSLCOMMERZ Hosted Payment Page, currency BDT (stored internally as integer poisha), sandbox first and production/live later via environment variables. Server-side Session API initialization, Success/Fail/Cancel callback URLs (untrusted), IPN endpoint, Order Validation API validation, idempotent processing, and `risk_level = 1` delivery hold until admin verification release.
- **AI**: OpenAI API called only from the Express backend; `OPENAI_API_KEY` and configurable `OPENAI_MODEL` are server-only environment variables and are never exposed to the frontend. No AI calls in Phase 1.
- **File Storage**: Private AWS S3 bucket (no public access). `fileId` stores the S3 object key; short-lived presigned download URLs are generated server-side only after purchase and ownership verification. No uploads/downloads in Phase 1.
- **Checkout**: One-page Checkout combining cart review, server-derived order summary, and payment initiation; preserves the existing order/payment endpoints and formulas. Not implemented in Phase 1.

## Project Structure (Phase 1)

```text
server/
├── docs/                        # Central architecture documentation (6 files)
├── scripts/
│   └── check-syntax.mjs         # Runs `node --check` across src/ and scripts/
├── src/
│   ├── config/
│   │   ├── auth.js              # Better Auth + mongodbAdapter(db) foundation
│   │   ├── database.js          # Mongoose connection + truthful DB status
│   │   └── env.js               # Environment loading and validation
│   ├── middleware/
│   │   └── errorHandler.js      # Centralized error handler + 404 handler
│   ├── routes/
│   │   └── health.routes.js     # GET /api/health
│   ├── utils/
│   │   └── AppError.js          # Operational error helper
│   ├── app.js                   # Express app (security, CORS, parsing, routes)
│   └── server.js                # Startup, DB connection, auth wiring, shutdown
├── .env.example                 # Environment variable template (no secrets)
├── .gitignore
├── package.json
└── README.md
```

## Getting Started

### Prerequisites

- Node.js `>=20.19.0` and npm
- MongoDB connection URI (local MongoDB or a hosted cluster) for database/auth features

### Setup

```bash
npm install
cp .env.example .env
```

Edit `.env` with your local values. Never commit `.env`.

- To start without a database, leave `MONGODB_URI` empty. The server starts and `/api/health` truthfully reports `"database": "not_configured"`.
- To connect MongoDB, set `MONGODB_URI`. The server attempts the connection at startup; if the connection fails, it still starts and `/api/health` reports `"database": "disconnected"` (credentials are redacted from logs).
- To mount the Better Auth foundation handler at `/api/auth/*`, a successful MongoDB connection and a non-empty `BETTER_AUTH_SECRET` (secure random value of at least 32 characters) are required. Full auth flows/UI/RBAC are Phase 2 work.
- Use a dedicated test database (for example `pixelmart_test`) for auth verification; never point tests at production user data.
- `CLIENT_ORIGIN` accepts comma-separated explicit origins only (for example `http://localhost:3000,https://app.example.com`). Entries are validated and normalized (trailing slash removed); wildcard `*`, credentials, and paths are rejected because CORS is configured with credentials.

### Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start the server with Node's watch mode |
| `npm start` | Start the server |
| `npm run check` | Run `node --check` syntax checks across all `src/` and `scripts/` files |

### Health Check

```bash
curl http://localhost:5000/api/health
```

Response:

```json
{
  "success": true,
  "data": {
    "status": "ok",
    "database": "connected | disconnected | not_configured"
  }
}
```

`database` is reported truthfully: `not_configured` when `MONGODB_URI` is absent, `connected` only after a successful MongoDB connection, and `disconnected` otherwise.

### Error Responses

Centralized error and 404 handling return a consistent shape:

```json
{
  "success": false,
  "error": "Route not found: GET /api/unknown",
  "code": "ERR_NOT_FOUND"
}
```

Malformed JSON request bodies return `400` with code `ERR_INVALID_JSON`; unexpected errors return `500` with code `ERR_INTERNAL_SERVER_ERROR` without leaking stack traces.

## Environment Variables

Copy `.env.example` to `.env` and fill in local values. Secrets are never committed.

| Variable | Used in Phase 1 | Description |
|----------|-----------------|-------------|
| `NODE_ENV` | Yes | `development`, `test`, or `production` |
| `PORT` | Yes | Server port (default `5000`) |
| `MONGODB_URI` | Yes | MongoDB connection string (optional for starting without DB) |
| `BETTER_AUTH_SECRET` | Yes (auth foundation) | Server-only random secret for Better Auth |
| `BETTER_AUTH_URL` | Yes (auth foundation) | Base URL of the server for Better Auth (default `http://localhost:<PORT>`) |
| `CLIENT_ORIGIN` | Yes | Allowed client origin(s) for CORS and Better Auth trusted origins; comma-separated explicit http(s) origins (wildcards rejected; normalized without trailing slash) |
| `SERVER_PUBLIC_URL` | Optional | Public server URL used for callback URLs |
| `SSLCOMMERZ_IS_SANDBOX` | Optional | `true` (default) for sandbox, `false` for production |
| `SSLCOMMERZ_STORE_ID` | Optional | Server-only SSLCOMMERZ store ID |
| `SSLCOMMERZ_STORE_PASSWORD` | Optional | Server-only SSLCOMMERZ store password |
| `SSLCOMMERZ_RETURN_URL` / `FAIL_URL` / `CANCEL_URL` / `IPN_URL` | Optional | Backend callback URLs (must be publicly reachable in real use) |
| `CLIENT_PAYMENT_SUCCESS_URL` / `FAILURE_URL` / `CANCEL_URL` | Optional | Frontend result pages (empty = JSON responses) |
| `OPENAI_API_KEY` | Optional | Server-only AI provider key (never exposed to frontend) |
| `OPENAI_MODEL` | Optional | AI model identifier |
| `OPENAI_BASE_URL` | Optional | OpenAI-compatible base URL (default `https://api.openai.com/v1`) |
| `AWS_REGION` | Optional | AWS region for the private S3 bucket |
| `AWS_S3_BUCKET` | Optional | Private S3 bucket name |
| `AWS_ACCESS_KEY_ID` | Optional | Server-only AWS access key ID |
| `AWS_SECRET_ACCESS_KEY` | Optional | Server-only AWS secret access key |
| `AWS_S3_FORCE_PATH_STYLE` | Optional | `true` only for S3-compatible providers requiring path-style URLs |

All SSLCOMMERZ/S3/AI variables are optional: the API starts without them and the related features return `503` until configured.

## Testing

Test scripts run against the configured MongoDB and always use isolated test databases with document-level cleanup (never `dropDatabase()`):

```bash
npm run check                      # syntax checks
node test-api-foundation.mjs       # foundation utilities
node test-auth.mjs                 # auth middleware contracts
node test-auth-integration.mjs     # real HTTP Better Auth sessions
node test-commission.mjs           # commission allocation
node test-payment-model.mjs        # payment schema + unique indexes
node test-payment-session.mjs      # gateway client + session service
node test-payment-validation.mjs   # Order Validation API
node test-payment-finalization.mjs # idempotent finalization
node test-payment-callbacks.mjs    # success/failure/cancel/IPN
node test-payment-api.mjs          # initiation API
node test-download-authorization.mjs
node test-seller-dashboard.mjs
node test-recommendation.mjs
node test-reviews-applications.mjs
node test-task15-apis.mjs
node test-task16-features.mjs
```

Some scripts need `--env-file=.env` to see `MONGODB_URI` (they do not import the config module). Tests that require gateway/S3/AI credentials use mocked HTTP and clearly report that real external integration was not tested.

## Deployment Checklist

1. Provision MongoDB (replica set for transactions) and set `MONGODB_URI`.
2. Set `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` (HTTPS in production) and `CLIENT_ORIGIN`.
3. Configure SSLCOMMERZ credentials and publicly reachable HTTPS callback URLs.
4. Create a **private** S3 bucket (Block Public Access on) and set the AWS variables.
5. Set `OPENAI_API_KEY`/`OPENAI_MODEL` if AI recommendations are needed.
6. Run behind HTTPS so Better Auth session cookies use `Secure`.
7. `npm install && npm start` (or a process manager).

Deployment has not been performed (no hosting account access in this environment).

## Private S3 Setup (product files and images)

All objects (digital product files, thumbnails, preview images) are stored in **one private bucket**. Only object keys are stored in MongoDB; the API issues short-lived presigned URLs (downloads <= 300 s, image display 120 s, uploads <= 300 s).

Required variables: `AWS_REGION`, `AWS_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`; optional `AWS_S3_FORCE_PATH_STYLE` and `AWS_S3_MAX_IMAGE_BYTES` (default 5 MB).

Supported images: JPEG, PNG, WebP (SVG is rejected). Preview images are limited to 5 per product.

Bucket requirements:

1. **Block all public access** (no public ACLs, no public bucket policy).
2. Minimal IAM policy for the API user: `s3:PutObject`, `s3:GetObject`, `s3:HeadObject` on `arn:aws:s3:::<bucket>/products/*`.
3. **CORS** for browser `PUT` uploads and image `GET`s (adjust origins):
   ```json
   [{
     "AllowedOrigins": ["http://localhost:3000", "https://your-frontend.example.com"],
     "AllowedMethods": ["GET", "PUT", "HEAD"],
     "AllowedHeaders": ["Content-Type"],
     "ExposeHeaders": ["ETag"],
     "MaxAgeSeconds": 3000
   }]
   ```

Upload flow: `POST /api/seller/products/image-upload-url` (seller) -> presigned PUT to `products/<sellerId>/images/<uuid>.<ext>` -> the seller's product creation sends only the object key, which the API re-validates (prefix, extension, HeadObject metadata: content type/size) before storing it.

Display flow: `GET /api/products/:productId/image/:kind` (public for approved products, owner for any status) redirects to a fresh signed URL; `GET /api/products/:productId/images` returns signed thumbnail/preview URLs with expiry. Keys are never accepted from the client.

Local testing without AWS: the image test suite uses fake credentials and computes signatures offline; a real S3 upload/download is only possible with real credentials.

## Security Notes

- `.env`, `.env.*` (except `.env.example`), dependencies, build output, coverage, logs, and IDE files are Git-ignored.
- No credentials, secrets, or environment files are tracked.
- CORS only allows configured `CLIENT_ORIGIN` origin(s) and enables credentials for HttpOnly cookies. Wildcard origins are rejected, and `CLIENT_ORIGIN` entries are validated and normalized.
- Better Auth keeps its secure defaults: session cookies are HttpOnly and `SameSite=Lax`; `Secure` is enabled when `BETTER_AUTH_URL` is HTTPS, so production must set an HTTPS `BETTER_AUTH_URL` and use HTTPS. Keep the Client and API on the same site (for example `https://app.example.com` and `https://api.example.com`) so the `SameSite=Lax` session cookie is sent; no security setting is weakened for local development.
- Better Auth origin/CSRF checks remain enabled. Browser requests from untrusted origins are rejected, and `trustedOrigins` is restricted to configured `CLIENT_ORIGIN` values. Keep `NODE_ENV=production` in production; Better Auth relaxes its origin check in its test mode.
- Helmet sets security headers; `x-powered-by` is disabled.
- Database connection strings are redacted from logs.
- Better Auth `role`, `sellerApplication`, and `isBlocked` are configured as server-controlled (`input: false`), so clients cannot assign elevated roles at signup. The default role is `buyer`.
- `NEXT_PUBLIC_*` variables belong only in the Client; server secrets must never be sent to the browser.

## Remaining Work (Phase 2+)

- **Phase 2**: Mongoose application models (6 collections), Better Auth signup/login/logout/me flows, role verification and blocked-user middleware, seller application flow, registration/login UI.
- **Phase 3**: Product CRUD, moderation lifecycle, search/filter/sort/pagination, categories, reviews, private AWS S3 upload/storage foundation.
- **Phase 4**: Cart and draft orders, multi-vendor orders with largest-remainder commission allocation, one-page Checkout, SSLCOMMERZ Hosted Payment Page integration (session init, callbacks, IPN, Order Validation API, risk-hold), downloads via short-lived S3 presigned URLs, admin refunds.
- **Phase 5**: OpenAI backend-only recommendations, review moderation, wishlist/favorites, full dashboards and aggregation stats, security hardening (rate limiting, CSRF review, production deployment) and end-to-end testing.

## Notes

- Frontend implementation belongs in [pixelmart-client](https://github.com/hridoycoders/pixelmart-client).
- No SSLCOMMERZ, OpenAI, or AWS S3 integrations are implemented in Phase 1.
- No `.env` or secret files are tracked; see `.env.example` for placeholders and `docs/PROJECT_ARCHITECTURE.md` for full documentation.
