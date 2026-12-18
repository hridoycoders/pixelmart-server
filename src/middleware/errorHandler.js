import { AppError } from "../utils/AppError.js";

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, `Route not found: ${req.method} ${req.originalUrl}`, "ERR_NOT_FOUND"));
}

function isMalformedJson(error) {
  return (
    error?.type === "entity.parse.failed" ||
    (error instanceof SyntaxError && error.status === 400 && "body" in error)
  );
}

export function errorHandler(error, req, res, _next) {
  let statusCode = 500;
  let code = "ERR_INTERNAL_SERVER_ERROR";
  let message = "Internal server error";

  if (error instanceof AppError) {
    statusCode = error.statusCode;
    code = error.code;
    message = error.message;
  } else if (isMalformedJson(error)) {
    statusCode = 400;
    code = "ERR_INVALID_JSON";
    message = "Malformed JSON request body";
  } else if (error?.type === "entity.too.large") {
    statusCode = 413;
    code = "ERR_PAYLOAD_TOO_LARGE";
    message = "Request body is too large";
  }

  if (statusCode >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl}:`, error);
  }

  if (res.headersSent) {
    return;
  }

  res.status(statusCode).json({
    success: false,
    error: message,
    code,
  });
}
