# PixelMart Server

Backend repository for the PixelMart digital product marketplace.

## Technology Stack
- **Runtime**: Node.js with ES Modules
- **Framework**: Express.js with modular architecture
- **Database**: MongoDB with Mongoose ODM
- **Authentication**: Better Auth with MongoDB adapter
- **API**: RESTful endpoints with consistent error handling
- **AI**: Express backend AI-powered product recommendations
- **Payment**: Stripe or SSLCommerz integration (pending decision)

## Architecture Documentation
The complete project architecture is documented in the root repository:
- `PROJECT_ARCHITECTURE.md` - Full system architecture
- `DATABASE_SCHEMA.md` - MongoDB collection schemas (6 application collections)
- `API_DOCUMENTATION.md` - RESTful API reference (39+ endpoints)
- `DEVELOPMENT_ROADMAP.md` - 7-phase implementation roadmap
- `REQUIREMENT_CHECKLIST.md` - All original assignment requirements

## Repository Responsibilities
- Express.js backend API implementation
- Better Auth configuration with MongoDB adapter (`modelName: "users"`)
- JWT authentication with HttpOnly cookie session management
- Role-Based Access Control (RBAC) for Admin, Seller, Buyer
- Product CRUD operations with status moderation (`pending` → `approved` → `rejected`/`archived`)
- Multi-vendor order management with per-item seller references
- Payment initialization, verification, and webhook handling
- Platform 10% commission tracking (`Math.floor(subtotal × 0.10)`)
- Seller earnings calculation (90% of subtotal to seller)
- Secure digital product file storage via `fileId` references
- Product approval/rejection/archival by admin
- Seller application flow (pending → approved/rejected by admin)
- MongoDB indexing strategy and aggregation pipelines
- Admin dashboard statistics across all 6 collections
- Blocked-user enforcement and security middleware

## Getting Started
```bash
npm install
npm run dev
```

## Notes
- This repository contains only the backend/server-side implementation.
- Frontend client implementation is in the `pixelmart-client` repository.
- Database schemas are documented in `DATABASE_SCHEMA.md` at the project root.
- API specifications are in `API_DOCUMENTATION.md` at the project root.
- See root `PROJECT_ARCHITECTURE.md` for full system design.
- Payment gateway and AI provider choices are explicitly marked as pending decisions.