import { config } from '../config.js';
import { HttpError, unauthorized } from '../utils/httpError.js';
import { verifyToken } from '../services/auth.service.js';

/** Resolves the Bearer token into req.user */
export const requireAuth = (repos) => async (req, _res, next) => {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) throw unauthorized();
  const claims = verifyToken(h.slice(7));
  const user = await repos.users.byId(claims.sub);
  if (user && claims.version !== user.session_version) throw unauthorized('Sign in again');
  if (!user) throw unauthorized('Account no longer exists');
  _res.setHeader('Cache-Control', 'no-store');
  req.user = user;
  next();
};

export function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'");
  if (config.isProduction) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  next();
}

/** Fixed-window limiter keyed by ip (+ optional extra key). In-memory — fine for a single node. */
export function rateLimit({ windowMs, max, keyFn = () => '' }) {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, windowMs).unref();
  return (req, _res, next) => {
    const key = `${req.ip}|${keyFn(req)}`, now = Date.now();
    let h = hits.get(key);
    if (!h || h.reset < now) { h = { n: 0, reset: now + windowMs }; hits.set(key, h); }
    if (++h.n > max) throw new HttpError(429, 'Too many attempts — try again in a minute');
    next();
  };
}

export const notFoundApi = (_req, _res, next) => next(new HttpError(404, 'Endpoint not found'));

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Payload too large' });
  if (err instanceof SyntaxError && 'body' in err) return res.status(400).json({ error: 'Malformed JSON' });
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, details: err.details });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
}
