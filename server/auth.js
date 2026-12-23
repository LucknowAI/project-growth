import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

const COOKIE = 'session';
const WEEK = 7 * 24 * 3600 * 1000;
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']); // the only places sign-in may use plain HTTP
const WINDOW = 15 * 60000;
const TRIES = 30; // people on one office network share an address

/** One customer usually controls a whole IPv6 /64, so those count as one address. */
export function addressKey(ip = '') {
  const v4 = ip.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4 || !ip.includes(':')) return v4?.[1] ?? ip;
  const [head, tail] = ip.split('%')[0].split('::').map((part) => part.split(':').filter(Boolean));
  const groups = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return groups.slice(0, 4).map((g) => Number.parseInt(g, 16).toString(16)).join(':');
}

const digest = (text) => createHash('sha256').update(String(text)).digest();
const same = (a, b) => timingSafeEqual(digest(a), digest(b));

export function createAuth({ password, secret }) {
  // Changing the password signs everyone out.
  const sign = (expires) => createHmac('sha256', `${secret}:${password}`).update(String(expires)).digest('base64url');
  const attempts = new Map();
  const recent = (key) => (attempts.get(key) ?? []).filter((t) => Date.now() - t < WINDOW);

  const valid = (req) => {
    const cookie = (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    const [expires, signature] = (cookie ?? '').split('.');
    return Boolean(signature) && Number(expires) > Date.now() && same(signature, sign(expires));
  };
  const cookie = (req, value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${LOCAL.has(req.hostname) ? '' : '; Secure'}`;

  return {
    valid,
    require(req, res, next) {
      if (valid(req)) return next();
      return res.status(401).json({ error: 'Sign in to continue.' });
    },
    login(req, res) {
      const key = addressKey(req.ip);
      const tries = recent(key);
      if (tries.length >= TRIES) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
      if (typeof req.body?.password !== 'string' || !same(req.body.password, password)) {
        if (attempts.size > 10000) for (const k of attempts.keys()) if (!recent(k).length) attempts.delete(k);
        attempts.set(key, [...tries, Date.now()]);
        return res.status(401).json({ error: 'That password is not right.' });
      }
      const expires = Date.now() + WEEK;
      res.setHeader('Set-Cookie', cookie(req, `${expires}.${sign(expires)}`, WEEK / 1000));
      return res.json({ ok: true });
    },
    logout(req, res) {
      res.setHeader('Set-Cookie', cookie(req, '', 0));
      res.json({ ok: true });
    },
  };
}
