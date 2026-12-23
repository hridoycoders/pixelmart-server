import mongoose, { Schema, model } from "mongoose";

const categorySchema = new Schema(
  {
    name: {
      type: String,
      required: [true, "Category name is required"],
      minlength: [2, "Category name must be at least 2 characters"],
      maxlength: [100, "Category name must not exceed 100 characters"],
      unique: true,
    },
    slug: {
      type: String,
      required: [true, "Category slug is required"],
      lowercase: true,
      unique: true,
      index: true,
    },
    description: {
      type: String,
      maxlength: [500, "Description must not exceed 500 characters"],
    },
    image: {
      type: String,
      default: "/placeholder-category.svg",
    },
    active: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

// Unique index on slug is already enforced by unique: true
// Additional index for active categories
categorySchema.index({ active: 1, slug: 1 });

export const Category = model("Category", categorySchema);