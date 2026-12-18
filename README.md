# PixelMart Server

Backend repository for the PixelMart digital product marketplace.

**Phase 1 infrastructure is implemented** in this repository. Marketplace business features are intentionally deferred to later phases (see [Remaining Work](#remaining-work-phase-2)). The only public API endpoint currently implemented is the infrastructure health check.

> **Verification status:** Real MongoDB connectivity and database-backed Better Auth flows require a valid test `MONGODB_URI` (and `BETTER_AUTH_SECRET`). Without one, the server truthfully reports `database: "not_configured"` or `"disconnected"` and the auth handler is not mounted. Phase 2 should not begin until the real database/auth verification passes against a dedicated test database.

## Technology Stack (Phase 1)

- **Runtime**: Node.js (`>=20.19.0`) with JavaScript ES Modules
- **Framework**: Express.js 5 (modular structure, centralized error handling, 404 handling)
- **Database**: MongoDB with Mongoose ODM (connection only; no application models/collections yet)
- **Authentication foundation**: Better Auth with the official `@better-auth/mongo-adapter` (`mongodbAdapter(db)`), database-backed default sessions, string user IDs, and server-controlled roles (no auth UI or full RBAC yet)
- **Security middleware**: Helmet, CORS restricted to the configured client origin(s), JSON parsing, cookie parsing
- **Configuration**: `dotenv` with `.env.example` placeholders (no secrets committed)

Not integrated in Phase 1: SSLCOMMERZ, OpenAI, AWS S3, application Mongoose models, or full authentication endpoints/UI.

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
| `SERVER_PUBLIC_URL` | Reserved | Public server URL used for callback URLs in Phase 4 |
| `SSLCOMMERZ_ENV` | Reserved (Phase 4) | `sandbox` first; production/live later |
| `SSLCOMMERZ_STORE_ID` | Reserved (Phase 4) | Server-only SSLCOMMERZ store ID |
| `SSLCOMMERZ_STORE_PASSWORD` | Reserved (Phase 4) | Server-only SSLCOMMERZ store password |
| `OPENAI_API_KEY` | Reserved (Phase 5) | Server-only OpenAI API key (never exposed to frontend) |
| `OPENAI_MODEL` | Reserved (Phase 5) | Configurable OpenAI model identifier |
| `AWS_REGION` | Reserved (Phase 3/5) | AWS region for the private S3 bucket |
| `AWS_S3_BUCKET` | Reserved (Phase 3/5) | Private S3 bucket name |
| `AWS_ACCESS_KEY_ID` | Reserved (Phase 3/5) | Server-only AWS access key ID |
| `AWS_SECRET_ACCESS_KEY` | Reserved (Phase 3/5) | Server-only AWS secret access key |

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
