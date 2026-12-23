// Request validation middleware for PixelMart API endpoints.
// Uses Zod for schema-based validation.

import { z } from "zod";

// Schema definitions
export const productSchema = z.object({
  title: z.string().min(3, "Title must be at least 3 characters"),
  description: z.string().min(10, "Description must be at least 10 characters"),
  price: z
    .number()
    .int()
    .min(0, "Price must be non-negative")
    .transform((val) => {
      if (!Number.isInteger(val) || !Number.isSafeInteger(val)) {
        throw new Error("Price must be a non-negative safe integer");
      }
      return val;
    }),
  discountPrice: z
    .number()
    .int()
    .min(0, "Discount price must be non-negative")
    .optional(),
  category: z.string().min(1, "Category is required"),
  tags: z.array(z.string()).optional(),
  previewImages: z.array(z.string()).optional(),
  thumbnail: z.string().optional(),
  fileType: z.string().optional(),
  fileId: z.string().optional(),
  approvalStatus: z
    .enum(["pending", "approved", "rejected"])
    .default("pending"),
  active: z.boolean().default(true),
});

export const productUpdateSchema = z.object({
  title: z.string().min(3).optional(),
  description: z.string().min(10).optional(),
  shortDescription: z.string().max(200).optional(),
  price: z
    .number()
    .int()
    .min(0)
    .optional(),
  discountPrice: z
    .number()
    .int()
    .min(0)
    .optional(),
  category: z.string().min(1).optional(),
  tags: z.array(z.string()).optional(),
  previewImages: z.array(z.string()).optional(),
  thumbnail: z.string().optional(),
  // Private image keys (validated as seller-owned objects in the controller).
  thumbnailKey: z.string().trim().max(1024).optional(),
  previewImageKeys: z.array(z.string().trim().max(1024)).max(5, "At most 5 preview images").optional(),
  fileType: z.string().optional(),
  fileId: z.string().optional(),
  approvalStatus: z
    .enum(["pending", "approved", "rejected"])
    .optional(),
  active: z.boolean().optional(),
});

export const orderSchema = z.object({
  buyer: z.string().min(1, "Buyer ID is required"),
  items: z
    .array(
      z.object({
        product: z.string().min(1, "Product ID is required"),
        seller: z.string().min(1, "Seller ID is required"),
        quantity: z.number().int().min(1, "Quantity must be at least 1"),
        priceSnap: z.number().int().min(0, "Price must be non-negative"),
        lineSubtotal: z.number().int().min(0, "Line subtotal must be non-negative"),
      })
    )
    .min(1, "At least one item is required"),
  sellerAllocations: z
    .array(
      z.object({
        sellerId: z.string().min(1, "Seller ID is required"),
        sellerSubtotal: z.number().int().min(0, "Seller subtotal must be non-negative"),
        allocatedCommission: z.number().int().min(0, "Allocated commission must be non-negative"),
        sellerNetEarning: z.number().int().min(0, "Net earning must be non-negative"),
      })
    )
    .optional(),
  subtotal: z.number().int().min(0, "Subtotal must be non-negative"),
  platformCommission: z.number().int().min(0, "Commission must be non-negative"),
  sellerNetEarning: z.number().int().min(0, "Net earning must be non-negative"),
  total: z.number().int().min(0, "Total must be non-negative"),
  paymentStatus: z
    .enum(["pending", "completed", "failed", "refunded"])
    .optional()
    .default("pending"),
  orderStatus: z
    .enum(["pending", "confirmed", "shipped", "delivered", "cancelled"])
    .optional()
    .default("pending"),
});

export const orderItemSchema = z.object({
  quantity: z.number().int().min(1, "Quantity must be at least 1"),
  priceSnap: z.number().int().min(0, "Price must be non-negative"),
  lineSubtotal: z.number().int().min(0, "Line subtotal must be non-negative"),
});

export const paymentSchema = z.object({
  order: z.string().min(1, "Order ID is required"),
  buyer: z.string().min(1, "Buyer ID is required"),
  amount: z.number().int().min(0, "Amount must be non-negative"),
  currency: z.string().default("BDT"),
  provider: z.string(),
  providerReference: z.string().optional(),
  transactionId: z.string().optional(),
  paymentStatus: z
    .enum(["pending", "completed", "failed", "refunded"])
    .optional()
    .default("pending"),
  verificationMetadata: z.object({}).optional(),
});

export const reviewSchema = z.object({
  product: z.string().min(1, "Product ID is required"),
  buyer: z.string().min(1, "Buyer ID is required"),
  rating: z.number().int().min(1, "Rating must be at least 1").max(5, "Rating must not exceed 5"),
  content: z.string().max(1000, "Content must not exceed 1000 characters"),
  moderationStatus: z.enum(["pending", "approved", "rejected"]).default("pending"),
  verifiedPurchase: z.boolean().default(false),
});

export const registerSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  role: z.enum(["buyer", "seller", "admin"]).default("buyer"),
}).refine((data) => data.role !== "seller" && data.role !== "admin", {
  message: "Role must be 'buyer' by default - cannot be set by client",
  path: ["role"],
});

export const profileUpdateSchema = z.object({
  displayName: z.string().optional(),
});

// Own-profile update: only the display name is editable (strict).
export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
  })
  .strict();

// Cart item validation schemas
export const addCartItemSchema = z.object({
  productId: z.string().min(1, "Product ID is required"),
  quantity: z.number().int().min(1, "Quantity must be at least 1").default(1),
});

export const updateCartItemSchema = z.object({
  quantity: z.number().int().min(1, "Quantity must be at least 1").optional(),
});

export const createOrderSchema = z.object({
  // No client-supplied financial fields; all derived server-side
  // Only product IDs and quantities are validated
  items: z.array(z.object({
    productId: z.string().min(1, "Product ID is required"),
    quantity: z.number().int().min(1, "Quantity must be at least 1").default(1),
  })).min(1, "At least one item is required"),
});

// Order list query validation
export const orderListQuerySchema = z.object({
  page: z.string().optional().default("1"),
  limit: z.string().optional().default("12"),
  status: z.enum(["pending", "confirmed", "shipped", "delivered", "cancelled"]).optional(),
});

// Cancel order validation
export const cancelOrderSchema = z.object({
  orderStatus: z.enum(["pending"]).optional(),
});

// Payment initiation validation.
// Only orderId and the buyer's own contact details are accepted.
// Strict objects reject buyer ID, amount, currency, seller ID, commission,
// transaction ID, or gateway credentials supplied by the client.
export const initiatePaymentSchema = z
  .object({
    orderId: z
      .string()
      .regex(/^[a-fA-F0-9]{24}$/, "Invalid order ID"),
    customer: z
      .object({
        name: z.string().trim().min(1, "Customer name is required").max(100),
        email: z.string().trim().email("Customer email is invalid").max(200),
        phone: z.string().trim().min(6, "Customer phone is required").max(20),
        address1: z.string().trim().min(1, "Customer address is required").max(200),
        city: z.string().trim().min(1, "Customer city is required").max(100),
        country: z.string().trim().min(1).max(100).optional(),
      })
      .strict(),
  })
  .strict();

// Seller dashboard query validation.
// Strict: unknown keys (for example a client-supplied sellerId) are rejected.
export const sellerDashboardSalesQuerySchema = z
  .object({
    page: z.string().optional(),
    limit: z.string().optional(),
    paymentStatus: z.enum(["pending", "completed", "failed", "refunded"]).optional(),
    orderStatus: z.enum(["pending", "confirmed", "shipped", "delivered", "cancelled"]).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .strict();

export const sellerDashboardPerformanceQuerySchema = z
  .object({
    page: z.string().optional(),
    limit: z.string().optional(),
  })
  .strict();

// AI recommendation query validation (strict: no arbitrary filters).
export const recommendationQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(12).optional(),
  })
  .strict();

// ---- Reviews ----
export const createReviewSchema = z
  .object({
    productId: z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid product ID"),
    rating: z.number().int().min(1, "Rating must be at least 1").max(5, "Rating must not exceed 5"),
    content: z.string().trim().min(3, "Review must be at least 3 characters").max(1000, "Review must not exceed 1000 characters"),
  })
  .strict();

export const updateReviewSchema = z
  .object({
    rating: z.number().int().min(1).max(5).optional(),
    content: z.string().trim().min(3).max(1000).optional(),
  })
  .strict()
  .refine((data) => data.rating !== undefined || data.content !== undefined, {
    message: "Provide rating or content to update",
  });

export const moderateReviewSchema = z
  .object({
    moderationStatus: z.enum(["pending", "approved", "rejected"]),
    reason: z.string().trim().min(3, "Reason must be at least 3 characters").max(500).optional(),
  })
  .strict()
  .refine((data) => data.moderationStatus === "approved" || (data.reason !== undefined && data.reason.length >= 3), {
    message: "A moderation reason is required when rejecting or hiding a review",
    path: ["reason"],
  });

export const reviewListQuerySchema = z
  .object({
    page: z.string().optional(),
    limit: z.string().optional(),
  })
  .strict();

export const adminReviewQuerySchema = z
  .object({
    page: z.string().optional(),
    limit: z.string().optional(),
    moderationStatus: z.enum(["pending", "approved", "rejected"]).optional(),
    productId: z.string().regex(/^[a-fA-F0-9]{24}$/).optional(),
  })
  .strict();

// ---- Seller applications ----
export const sellerApplicationSchema = z
  .object({
    storeName: z.string().trim().min(2, "Store name must be at least 2 characters").max(100),
    storeDescription: z.string().trim().min(10, "Store description must be at least 10 characters").max(2000),
  })
  .strict();

export const sellerApplicationListQuerySchema = z
  .object({
    page: z.string().optional(),
    limit: z.string().optional(),
    status: z.enum(["pending", "approved", "rejected"]).optional(),
  })
  .strict();

export const sellerApplicationModerateSchema = z
  .object({
    action: z.enum(["approve", "reject"]),
    rejectionReason: z.string().trim().min(3).max(500).optional(),
  })
  .strict()
  .refine((data) => data.action !== "reject" || (data.rejectionReason && data.rejectionReason.length >= 3), {
    message: "A rejection reason is required when rejecting",
    path: ["rejectionReason"],
  });

// ---- Admin management ----
export const adminUserQuerySchema = z
  .object({
    page: z.string().optional(),
    limit: z.string().optional(),
    search: z.string().trim().max(200).optional(),
    role: z.enum(["buyer", "seller", "admin"]).optional(),
    blocked: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional(),
  })
  .strict();

export const adminPaymentQuerySchema = z
  .object({
    page: z.string().optional(),
    limit: z.string().optional(),
    status: z.enum(["pending", "completed", "failed", "refunded"]).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    search: z.string().trim().max(200).optional(),
  })
  .strict();

// ---- Public product search ----
const priceQuery = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

export const productSearchQuerySchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    category: z.string().trim().max(100).optional(),
    minPrice: priceQuery.optional(),
    maxPrice: priceQuery.optional(),
    minRating: z.coerce.number().min(1).max(5).optional(),
    fileType: z.string().trim().max(50).optional(),
    sort: z.enum(["newest", "price_asc", "price_desc", "best_selling"]).optional(),
    page: z.string().optional(),
    limit: z.string().optional(),
  })
  .strict()
  .refine((data) => data.minPrice === undefined || data.maxPrice === undefined || data.minPrice <= data.maxPrice, {
    message: "minPrice must not exceed maxPrice",
    path: ["maxPrice"],
  });

// ---- Seller product upload / creation ----
export const ALLOWED_PRODUCT_FILE_TYPES = ["pdf", "zip", "png", "jpg", "jpeg", "mp3", "mp4", "epub", "txt"];
export const MAX_PRODUCT_FILE_BYTES = 50 * 1024 * 1024; // 50 MB

// Thumbnail/preview images: raster formats only (SVG is rejected - it can
// carry scripts and no sanitization pipeline exists).
export const ALLOWED_IMAGE_TYPES = ["jpeg", "jpg", "png", "webp"];
export const MAX_PREVIEW_IMAGES = 5;
const HARD_MAX_IMAGE_BYTES = 10 * 1024 * 1024; // env limit is applied on top

export const productImageUploadSchema = z
  .object({
    fileName: z.string().trim().min(1, "File name is required").max(200),
    fileType: z.enum(ALLOWED_IMAGE_TYPES),
    fileSize: z.number().int().positive().max(HARD_MAX_IMAGE_BYTES, "Image exceeds the hard size limit"),
    purpose: z.enum(["thumbnail", "preview"]),
  })
  .strict();

export const productUploadSchema = z
  .object({
    fileName: z.string().trim().min(1, "File name is required").max(200),
    fileType: z.enum(ALLOWED_PRODUCT_FILE_TYPES),
    fileSize: z.number().int().positive().max(MAX_PRODUCT_FILE_BYTES, "File exceeds the 50 MB limit"),
  })
  .strict();

export const sellerProductCreateSchema = z
  .object({
    title: z.string().trim().min(3, "Title must be at least 3 characters").max(200),
    shortDescription: z.string().trim().min(1, "Short description is required").max(200),
    description: z.string().trim().min(10, "Description must be at least 10 characters"),
    price: z.number().int().min(0, "Price must be non-negative").max(Number.MAX_SAFE_INTEGER),
    discountPrice: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    category: z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid category ID"),
    tags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
    thumbnail: z.string().trim().max(500).optional(),
    thumbnailKey: z.string().trim().max(1024).optional(),
    previewImageKeys: z.array(z.string().trim().max(1024)).max(MAX_PREVIEW_IMAGES, "Too many preview images").optional(),
    fileId: z.string().trim().max(1024).optional(),
    fileType: z.enum(ALLOWED_PRODUCT_FILE_TYPES).optional(),
    fileSize: z.number().int().positive().max(MAX_PRODUCT_FILE_BYTES).optional(),
  })
  .strict()
  .refine((data) => data.discountPrice === undefined || data.discountPrice <= data.price, {
    message: "Discount price cannot exceed price",
    path: ["discountPrice"],
  });

// ---- Admin role management ----
export const adminRoleUpdateSchema = z
  .object({
    role: z.enum(["buyer", "seller", "admin"]),
  })
  .strict();

// Validation middleware
export function validateBody(schema) {
  return (req, res, next) => {
    try {
      const result = schema.parse({
        ...req.body,
        ...req.params,
        ...req.query,
      });
      req.body = result;
      next();
    } catch (error) {
      const errors = error.errors.map((err) => ({
        path: err.path.join("."),
        message: err.message,
      }));
      res.status(400).json({
        success: false,
        message: "Validation failed",
        errors,
      });
    }
  };
}

export function validateQueryParams(schema) {
  return (req, res, next) => {
    try {
      const result = schema.parse(req.query);
      req.query = result;
      next();
    } catch (error) {
      const errors = error.errors.map((err) => ({
        path: err.path.join("."),
        message: err.message,
      }));
      res.status(400).json({
        success: false,
        message: "Invalid query parameters",
        errors,
      });
    }
  };
}

export function validateParams(schema) {
  return (req, res, next) => {
    try {
      const result = schema.parse(req.params);
      req.params = result;
      next();
    } catch (error) {
      const errors = error.errors.map((err) => ({
        path: err.path.join("."),
        message: err.message,
      }));
      res.status(400).json({
        success: false,
        message: "Invalid path parameters",
        errors,
      });
    }
  };
}

/**
 * Validate query parameters using the provided Zod schema.
 * Returns validated query or throws a structured error.
 * @param {object} query - The query object to validate
 * @param {import('zod').ZodTypeAny} [schema] - Zod schema (defaults to a passthrough object)
 * @returns {object} - Validated query parameters
 */
export function validateQuery(query, schema = z.object({}).passthrough()) {
  try {
    return schema.parse(query);
  } catch (error) {
    const errors = error.errors.map((err) => ({
      path: err.path.join("."),
      message: err.message,
    }));
    throw {
      status: 400,
      code: "ERR_VALIDATION",
      message: "Invalid query parameters",
      errors,
    };
  }
}