/**
 * Lightweight in-memory fixed-window rate limiter with bounded memory.
 * Intended for single-instance Express deployments without external Redis.
 */
export function createRateLimiter({
  windowMs = 60_000,
  max = 60,
  message = "Too many requests. Please try again shortly.",
  maxEntries = 10_000,
  keyGenerator = (req) => String(req.ip || req.socket?.remoteAddress || "unknown"),
} = {}) {
  const buckets = new Map();
  let lastSweep = Date.now();

  return (req, res, next) => {
    const now = Date.now();
    if (now - lastSweep >= windowMs || buckets.size > maxEntries) {
      for (const [k, v] of buckets.entries()) {
        if (now >= v.resetAt) buckets.delete(k);
      }
      lastSweep = now;
    }

    const key = String(keyGenerator(req) || req.ip || req.socket?.remoteAddress || "unknown");
    let entry = buckets.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({
        error: "Rate limit exceeded",
        message,
        retryAfterSeconds: retryAfterSec,
      });
    }

    return next();
  };
}
