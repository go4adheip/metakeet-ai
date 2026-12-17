import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export function signToken(user) {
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
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({
      error: "Authentication required",
      message: "Sign in to access your company workspace.",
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
    req.companyId = decoded.companyId;
    return next();
  } catch {
    return res.status(401).json({
      error: "Session expired or invalid",
      message: "Please sign in again.",
    });
  }
}

export function requireRole(roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        error: "Forbidden",
        message: `Role '${req.user?.role || "unknown"}' cannot perform this action.`,
      });
    }
    return next();
  };
}
