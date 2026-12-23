import mongoose, { Schema, model } from "mongoose";

// Payment lifecycle (documentation only - order status updates are NOT performed here):
// 1. Attempt created:            Payment.paymentStatus = "pending", gateway_status = "pending".
// 2. Gateway session initialized: session key recorded; still pending.
// 3. Gateway validated:          Server-to-server verification of tran_id, amount, currency, order.
// 4. Payment completed:          Payment.paymentStatus = "completed" and verified_at set,
//                                ONLY after successful server-side gateway verification.
// 5. Payment failed/refunded:    gateway_status reflects the gateway outcome; failure_reason recorded.
//
// Critical invariants:
// - A Payment document's existence alone must NEVER mark an order paid.
// - Order.paymentStatus becomes "completed" only after verified payment processing succeeds
//   (implemented in a later task - not here).
// - A failed attempt must not mark the order paid.
// - Order.orderStatus and Order.paymentStatus are distinct from Payment.paymentStatus.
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
      min: [1, "Amount must be positive (minimum 1 poisha)"],
      validate: {
        validator: function (v) {
          // Number.isSafeInteger rejects NaN, Infinity, decimals and unsafe integers.
          return Number.isSafeInteger(v) && v >= 1;
        },
        message: "Payment amount must be a positive safe integer in BDT poisha",
      },
    },
    currency: {
      type: String,
      enum: ["BDT"],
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

// Index for order and buyer queries
// Note: transactionId uniqueness is declared at field level (unique + sparse).
paymentSchema.index({ order: 1 });
paymentSchema.index({ buyer: 1, createdAt: -1 });

// Gateway transaction uniqueness: a non-empty SSLCOMMERZ tran_id cannot be
// assigned to two Payment documents. Sparse allows multiple pending/failed
// attempts (missing tran_id) and legitimate retries with different tran_ids.
paymentSchema.index({ sslcommerz_tran_id: 1 }, { unique: true, sparse: true });

// Export the mongoose model
export const Payment = model("Payment", paymentSchema);