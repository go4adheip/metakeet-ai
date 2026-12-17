import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function errorHandler(err, _req, res, _next) {
  void _next;

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: "Validation failed",
      details: err.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
  }

  if (err instanceof HttpError) {
    return res.status(err.status).json({
      error: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
  }

  if (err?.code === "23505") {
    return res.status(409).json({
      error: "Duplicate record",
      message: "A record with this unique identifier already exists.",
    });
  }

  if (
    err?.code === "ECONNREFUSED" ||
    err?.code === "ETIMEDOUT" ||
    err?.code === "28P01" ||
    err?.code === "3D000"
  ) {
    return res.status(503).json({
      error: "PostgreSQL unavailable",
      message: `Database error (${err.code}): ${err.message}`,
    });
  }

  console.error("API Error:", err);
  return res.status(500).json({
    error: "Internal server error",
    message: process.env.NODE_ENV === "development" ? err.message : "Unexpected error",
  });
}
