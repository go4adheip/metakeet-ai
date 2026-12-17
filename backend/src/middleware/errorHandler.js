import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function errorHandler(err, req, res, _next) {
  void _next;

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: "Validation failed",
      details: err.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  if (err instanceof HttpError) {
    return res.status(err.status).json({
      error: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
  }

  // PostgreSQL unique violation / FK errors
  if (err?.code === "23505") {
    return res.status(409).json({
      error: "Duplicate record",
      message: "A record with this unique value already exists.",
    });
  }

  console.error("Unhandled API Error:", err);
  return res.status(500).json({
    error: "Internal server error",
    message: process.env.NODE_ENV === "development" ? err.message : "Unexpected error",
  });
}
