import mongoose, { Schema, model } from "mongoose";

const reviewSchema = new Schema(
  {
    product: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    buyer: {
      type: String,
      required: true,
      index: true,
    },
    rating: {
      type: Number,
      required: [true, "Rating is required"],
      min: [1, "Rating must be at least 1"],
      max: [5, "Rating must not exceed 5"],
    },
    content: {
      type: String,
      maxlength: [1000, "Review content must not exceed 1000 characters"],
    },
    moderationStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
    moderationReason: {
      type: String,
      default: null,
      maxlength: [500, "Moderation reason must not exceed 500 characters"],
    },
    moderatedBy: {
      type: String,
      default: null,
    },
    moderatedAt: {
      type: Date,
      default: null,
    },
    verifiedPurchase: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

// Index for product and buyer queries
reviewSchema.index({ product: 1, createdAt: -1 });
reviewSchema.index({ buyer: 1, createdAt: -1 });
reviewSchema.index({ moderationStatus: 1 });

// One review per buyer per product (database-enforced).
reviewSchema.index({ product: 1, buyer: 1 }, { unique: true });

// Public listing: approved reviews for a product, newest first.
reviewSchema.index({ product: 1, moderationStatus: 1, createdAt: -1 });

export const Review = model("Review", reviewSchema);