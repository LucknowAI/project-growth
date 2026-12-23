import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

const COOKIE = 'session';
const WEEK = 7 * 24 * 3600 * 1000;
const digest = (text) => createHash('sha256').update(String(text)).digest();
const same = (a, b) => timingSafeEqual(digest(a), digest(b));

export function createAuth({ password, secret, secure }) {
  // Changing the password signs everyone out.
  const sign = (expires) => createHmac('sha256', `${secret}:${password}`).update(String(expires)).digest('base64url');
  const attempts = new Map();

  const allowed = (key, limit) => {
    const now = Date.now();
    const recent = (attempts.get(key) ?? []).filter((t) => now - t < 15 * 60000);
    attempts.set(key, recent);
    return recent.length < limit;
  };
  const valid = (req) => {
    const cookie = (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    const [expires, signature] = (cookie ?? '').split('.');
    return Boolean(signature) && Number(expires) > Date.now() && same(signature, sign(expires));
  };
  const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;

  return {
    valid,
    require(req, res, next) {
      if (valid(req)) return next();
      return res.status(401).json({ error: 'Sign in to continue.' });
    },
    login(req, res) {
      // The per-address limit can be dodged by faking proxy headers, so there is a limit for everyone too.
      if (!allowed(req.ip, 10) || !allowed('all', 100)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
      if (typeof req.body?.password !== 'string' || !same(req.body.password, password)) {
        for (const key of [req.ip, 'all']) attempts.get(key).push(Date.now());
        return res.status(401).json({ error: 'That password is not right.' });
      }
      const expires = Date.now() + WEEK;
      res.setHeader('Set-Cookie', cookie(`${expires}.${sign(expires)}`, WEEK / 1000));
      return res.json({ ok: true });
    },
    logout(req, res) {
      res.setHeader('Set-Cookie', cookie('', 0));
      res.json({ ok: true });
    },
  };
}
