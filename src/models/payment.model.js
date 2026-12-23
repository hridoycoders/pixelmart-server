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

    // SSLCOMMERZ gateway fields
    gateway: {
      type: String,
      enum: ["sslcommerz"],
      default: "sslcommerz",
    },
    sslcommerz_tran_id: {
      type: String,
      sparse: true,
    },
    sslcommerz_session_key: {
      type: String,
    },
    gateway_status: {
      type: String,
      enum: ["pending", "completed", "failed", "refunded"],
      default: "pending",
    },
    gateway_response_reference: {
      type: String,
    },
    failure_reason: {
      type: String,
    },
    verified_at: {
      type: Date,
    },
  },
  { timestamps: true }
);

// Index for transaction ID uniqueness (only when present)
paymentSchema.index({ transactionId: 1 }, { sparse: true });

// Index for order and buyer queries
paymentSchema.index({ order: 1 });
paymentSchema.index({ buyer: 1, createdAt: -1 });

// Index for gateway transaction lookup (sparse allows multiple failed attempts before success)
paymentSchema.index({ sslcommerz_tran_id: 1 }, { sparse: true });

// Export the mongoose model
export const Payment = model("Payment", paymentSchema);