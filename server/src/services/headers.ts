import type { RequestHandler } from 'express';

export function securityHeaders(production: boolean): RequestHandler {
  const policy = [
    "default-src 'self'", "script-src 'self'", "object-src 'none'", "base-uri 'self'",
    "frame-ancestors 'none'", "form-action 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: https://books.google.com https://books.googleusercontent.com https://covers.openlibrary.org https://archive.org https://*.archive.org",
    "connect-src 'self' https://www.googleapis.com https://openlibrary.org",
  ];
  if (production) policy.push('upgrade-insecure-requests');
  return (_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy': policy.join('; '),
    });
    if (production) res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  };
}
