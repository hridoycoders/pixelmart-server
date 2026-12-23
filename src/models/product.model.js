import mongoose, { Schema, model } from "mongoose";

const productSchema = new Schema(
  {
    seller: {
      type: String,
      required: true,
    },
    title: {
      type: String,
      required: [true, "Product title is required"],
      minlength: [3, "Title must be at least 3 characters"],
      maxlength: [200, "Title must not exceed 200 characters"],
    },
    shortDescription: {
      type: String,
      required: [true, "Short description is required"],
      maxlength: [200, "Short description must not exceed 200 characters"],
    },
    description: {
      type: String,
      required: [true, "Product description is required"],
      minlength: [10, "Description must be at least 10 characters"],
    },
    price: {
      type: Number,
      required: [true, "Product price is required"],
      min: [0, "Price must be non-negative"],
      validate: {
        validator: Number.isSafeInteger,
        message: "Price must be a non-negative safe integer in BDT poisha",
      },
    },
    discountPrice: {
      type: Number,
      validate: {
        // null (no discount) is valid; a provided value must be a safe integer.
        validator: (value) => value === null || value === undefined || Number.isSafeInteger(value),
        message: "Discount price must be a non-negative safe integer in BDT poisha",
      },
      default: null,
    },
    category: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },
    seller: {
      type: String,
      required: true,
    },
    tags: [
      {
        type: String,
        maxlength: [50, "Tag must not exceed 50 characters"],
      },
    ],
    previewImages: [
      {
        type: String,
      },
    ],
    thumbnail: {
      type: String,
      default: "/placeholder-thumbnail.svg",
    },
    // Private S3 object keys (server-controlled). Only keys are stored -
    // never presigned URLs. Display happens through short-lived signed URLs.
    thumbnailKey: {
      type: String,
      default: null,
    },
    previewImageKeys: [
      {
        type: String,
      },
    ],
    fileType: {
      type: String,
      default: null,
    },
    fileSize: {
      type: Number,
      default: null,
    },
    fileId: {
      type: String,
      default: null,
    },
    approvalStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
    active: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

// Index for frequently queried fields
productSchema.index({ seller: 1, active: 1 });
// Public listing/search: approved+active filter with newest-first ordering.
// Also serves the plain { approvalStatus, active } prefix queries.
productSchema.index({ approvalStatus: 1, active: 1, createdAt: -1 });
// Public listing/search: approved+active filter with price sorting.
productSchema.index({ approvalStatus: 1, active: 1, price: 1 });
productSchema.index({ title: "text", description: "text" });

export const Product = model("Product", productSchema);