import mongoose, { Schema, model } from "mongoose";
import { allocateCommissionByLargestRemainder } from "../utils/commission-allocation.js";

const orderSchema = new Schema(
  {
    buyer: {
      type: String,
      required: true,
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
        lineSubtotal: {
          type: Number,
          required: true,
          min: [0, "Line subtotal must be non-negative"],
          validate: {
            validator: Number.isSafeInteger,
            message: "Line subtotal must be a non-negative safe integer in BDT poisha",
          },
        },
      },
    ],
    sellerAllocations: [
      {
        sellerId: {
          type: String,
          required: true,
        },
        sellerSubtotal: {
          type: Number,
          required: true,
          min: [0, "Seller subtotal must be non-negative"],
        },
        allocatedCommission: {
          type: Number,
          required: true,
          min: [0, "Commission must be non-negative"],
        },
        sellerNetEarning: {
          type: Number,
          required: true,
          min: [0, "Net earning must be non-negative"],
        },
      },
    ],
    subtotal: {
      type: Number,
      required: true,
      min: [0, "Subtotal must be non-negative"],
    },
    platformCommission: {
      type: Number,
      required: true,
      min: [0, "Commission must be non-negative"],
    },
    sellerNetEarning: {
      type: Number,
      required: true,
      min: [0, "Net earning must be non-negative"],
    },
    total: {
      type: Number,
      required: true,
      min: [0, "Total must be non-negative"],
    },
    paymentStatus: {
      type: String,
      enum: ["pending", "completed", "failed", "refunded"],
      default: "pending",
    },
    orderStatus: {
      type: String,
      enum: ["pending", "confirmed", "shipped", "delivered", "cancelled"],
      default: "pending",
    },
  },
  { timestamps: true }
);

// Indexes for frequently queried fields
orderSchema.index({ buyer: 1, createdAt: -1 });
orderSchema.index({ "items.product": 1 });
// Compound index for seller dashboard/sales queries
// (seller scope + payment status + newest-first ordering). Its prefix also
// serves plain "items.seller" queries, so no separate single-field index.
orderSchema.index({ "items.seller": 1, paymentStatus: 1, createdAt: -1 });

// Validation: ensure financial formula is consistent and allocate commission
// Promise-style middleware: Mongoose 9 no longer passes a `next` callback.
orderSchema.pre("save", function () {
  // Calculate line subtotals: priceSnap * quantity for each item
  if (this.items && this.items.length > 0) {
    // Calculate line subtotals
    this.items.forEach((item) => {
      if (item.priceSnap && item.quantity) {
        item.lineSubtotal = item.priceSnap * item.quantity;
      }
    });

    // Calculate overall subtotal
    this.subtotal = this.items.reduce(
      (sum, item) => sum + (item.lineSubtotal || 0),
      0
    );
  }

  // Only allocate commission if we have items and sellerAllocations aren't already set
  if (this.items && this.items.length > 0 && !this.sellerAllocations) {
    // Build seller subtotals
    const sellerSubtotals = buildSellerSubtotalsFromItems(this.items);

    // Allocate commission using largest-remainder method
    try {
      const allocations = allocateCommissionByLargestRemainder(
        sellerSubtotals,
        this.platformCommission
      );

      this.sellerAllocations = allocations.map((alloc) => ({
        sellerId: alloc.sellerId,
        sellerSubtotal: Number(alloc.sellerSubtotal),
        allocatedCommission: Number(alloc.allocatedCommission),
        sellerNetEarning: Number(alloc.sellerNetEarning),
      }));
    } catch (err) {
      // If allocation fails, set default values
      this.sellerAllocations = [];
    }
  }
});

// Helper: Build seller subtotals from order items
function buildSellerSubtotalsFromItems(items) {
  const sellerMap = new Map();

  items.forEach((item) => {
    const sellerId = item.seller;
    const lineSubtotal = item.lineSubtotal;

    if (!sellerMap.has(sellerId)) {
      sellerMap.set(sellerId, BigInt(0));
    }
    sellerMap.set(sellerId, sellerMap.get(sellerId) + BigInt(lineSubtotal));
  });

  return Array.from(sellerMap.entries()).map(([sellerId, subtotal]) => ({
    sellerId,
    subtotal: Number(subtotal),
  }));
}

// Export the mongoose model
export const Order = model("Order", orderSchema);
