import rateLimit from 'express-rate-limit';

const isTestEnv = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
const configuredRpm = Number(process.env.RATE_LIMIT_RPM || 120);

export const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTestEnv ? 100 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please wait a minute and retry.' },
});

export const aiEndpointLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTestEnv ? 200 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'AI evaluation rate limit reached. Please wait briefly before retrying.' },
});

export const generalApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTestEnv ? 1000 : Math.max(60, configuredRpm),
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/health' || req.path === '/ready',
  message: { error: 'Too many requests. Please slow down and try again.' },
});
