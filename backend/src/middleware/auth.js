import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export function signAuthToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      companyId: user.companyId,
      role: user.role,
      email: user.email,
      name: user.name,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

export function authenticate(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;

  if (!token) {
    return res.status(401).json({
      error: "Authentication required",
      message: "Missing Bearer authorization token.",
    });
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    req.user = {
      id: decoded.sub,
      companyId: decoded.companyId,
      role: decoded.role,
      email: decoded.email,
      name: decoded.name,
    };
    // Enforce company-level tenant isolation on every authenticated request
    req.companyId = decoded.companyId;
    return next();
  } catch {
    return res.status(401).json({
      error: "Invalid or expired token",
      message: "Please sign in again.",
    });
  }
}

export function requireRole(allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: "Forbidden",
        message: `Role '${req.user?.role || "unknown"}' is not permitted for this action.`,
      });
    }
    return next();
  };
}
