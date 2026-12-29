import type { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { RATE_LIMITS } from './config.ts';
import { getAuthUser } from './auth.ts';

/**
 * Helmet security headers with strict CSP tailored to this app's assets:
 * 'self', Google Fonts hosts used in index.html, and data: images.
 * Omits X-Frame-Options and frame-ancestors so iframe preview hosting keeps working.
 * HSTS is enabled strictly in production.
 */
export function buildHelmetMiddleware() {
  const isProd = process.env.NODE_ENV === 'production';
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: null,
      },
    },
    hsts: isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    frameguard: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    xContentTypeOptions: true,
    xPoweredBy: false,
  });
}

/**
 * Additional browser permission policy header.
 */
export function securityHeadersMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  next();
}

/**
 * Rate limiter for POST /api/auth/login: 10 attempts per 15 minutes per IP.
 */
export const loginRateLimiter = rateLimit({
  windowMs: RATE_LIMITS.login.windowMs,
  limit: RATE_LIMITS.login.limit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => ipKeyGenerator(req.ip || req.socket?.remoteAddress || 'unknown'),
  handler: (_req, res) => {
    res.status(429).json({
      error: 'تم تجاوز الحد المسموح لمحاولات الدخول. يرجى الانتظار والمحاولة لاحقاً.',
    });
  },
});

/**
 * Rate limiter for POST /api/generate: 10 requests per minute per authenticated user (or IP).
 * Mount AFTER requireAuth so req.authUser is populated.
 */
export const generateRateLimiter = rateLimit({
  windowMs: RATE_LIMITS.generate.windowMs,
  limit: RATE_LIMITS.generate.limit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => {
    const authUser = getAuthUser(req);
    if (authUser?.userId) return `user:${authUser.userId}`;
    return `ip:${ipKeyGenerator(req.ip || req.socket?.remoteAddress || 'unknown')}`;
  },
  handler: (_req, res) => {
    res.status(429).json({
      error: 'تم تجاوز الحد المسموح لطلبات التوليد في الدقيقة. يرجى الانتظار قليلاً ثم إعادة المحاولة.',
    });
  },
});

/**
 * Rate limiter for POST /api/outgoing/analyze: 10 requests per minute per authenticated user (or IP).
 * Mount AFTER requireAuth so req.authUser is populated.
 */
export const outgoingRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => {
    const authUser = getAuthUser(req);
    if (authUser?.userId) return `user:${authUser.userId}`;
    return `ip:${ipKeyGenerator(req.ip || req.socket?.remoteAddress || 'unknown')}`;
  },
  handler: (_req, res) => {
    res.status(429).json({
      error: 'تم تجاوز الحد المسموح لطلبات تحليل الكتب الصادرة في الدقيقة. يرجى الانتظار قليلاً ثم إعادة المحاولة.',
    });
  },
});
