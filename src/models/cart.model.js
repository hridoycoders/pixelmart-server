import mongoose, { Schema, model } from "mongoose";

const cartSchema = new Schema(
  {
    buyer: {
      type: String,
      required: true,
      unique: true,
    },
    items: [
      {
        product: {
          type: Schema.Types.ObjectId,
          ref: "Product",
          required: true,
        },
        seller: {
          type: String,
          required: true,
        },
        quantity: {
          type: Number,
          required: [true, "Quantity is required"],
          min: [1, "Quantity must be at least 1"],
          default: 1,
        },
        priceSnap: {
          type: Number,
          required: [true, "Price snapshot is required"],
          min: [0, "Price must be non-negative"],
          validate: {
            validator: Number.isSafeInteger,
            message: "Price snapshot must be a non-negative safe integer in BDT poisha",
          },
        },
        title: {
          type: String,
          required: true,
        },
        thumbnail: {
          type: String,
          default: "/placeholder-thumbnail.svg",
        },
      },
    ],
  },
  { timestamps: true }
);

// Note: the unique index on `buyer` is created by the field-level
// `unique: true` option; no separate schema-level index is declared here
// (a duplicate declaration triggers a Mongoose duplicate-index warning).

// Validation pre-save: ensure product exists and is approved/active runs at query time

// Export the mongoose model
export const Cart = model("Cart", cartSchema);