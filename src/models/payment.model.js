import mongoose, { Schema, model } from "mongoose";

const paymentSchema = new Schema(
  {
    order: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },
    buyer: {
      type: String,
      required: true,
      index: true,
    },
    amount: {
      type: Number,
      required: [true, "Payment amount is required"],
      min: [0, "Amount must be positive"],
    },
    currency: {
      type: String,
      default: "BDT",
    },
    providerReference: {
      type: String,
      default: null,
    },
    transactionId: {
      type: String,
      unique: true,
      sparse: true,
    },
    paymentStatus: {
      type: String,
      enum: ["pending", "completed", "failed", "refunded"],
      default: "pending",
    },
    verificationMetadata: {
      type: Map,
      of: String,
      default: {},
    },
  },
  { timestamps: true }
);

// Index for transaction ID uniqueness
paymentSchema.index({ transactionId: 1 }, { sparse: true });

// Index for order and buyer queries
paymentSchema.index({ order: 1 });
paymentSchema.index({ buyer: 1, createdAt: -1 });