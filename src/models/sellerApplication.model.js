import mongoose, { Schema, model } from "mongoose";

// Buyer-to-Seller application. The applicant is a Better Auth string user ID.
// Status transitions are admin-controlled: pending -> approved | rejected.
// An approved application is the only path from Buyer to Seller role.
const sellerApplicationSchema = new Schema(
  {
    applicant: {
      type: String,
      required: true,
    },
    storeName: {
      type: String,
      required: [true, "Store name is required"],
      trim: true,
      minlength: [2, "Store name must be at least 2 characters"],
      maxlength: [100, "Store name must not exceed 100 characters"],
    },
    storeDescription: {
      type: String,
      required: [true, "Store description is required"],
      trim: true,
      minlength: [10, "Store description must be at least 10 characters"],
      maxlength: [2000, "Store description must not exceed 2000 characters"],
    },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
    reviewedBy: {
      type: String,
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      default: null,
      maxlength: [500, "Rejection reason must not exceed 500 characters"],
    },
  },
  { timestamps: true }
);

// History and admin queue lookups.
sellerApplicationSchema.index({ applicant: 1, createdAt: -1 });
sellerApplicationSchema.index({ status: 1, createdAt: -1 });

// At most ONE pending application per applicant (database-enforced).
sellerApplicationSchema.index(
  { applicant: 1 },
  { unique: true, partialFilterExpression: { status: "pending" } }
);

export const SellerApplication = model("SellerApplication", sellerApplicationSchema);
