export class AppError extends Error {
  constructor(statusCode, message, code = "ERR_INTERNAL_SERVER_ERROR") {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
  }
}
