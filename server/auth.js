import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

const COOKIE = 'session';
const WEEK = 7 * 24 * 3600 * 1000;
const digest = (text) => createHash('sha256').update(String(text)).digest();
const same = (a, b) => timingSafeEqual(digest(a), digest(b));

export function createAuth({ password, secret, secure }) {
  // Changing the password signs everyone out.
  const sign = (expires) => createHmac('sha256', `${secret}:${password}`).update(String(expires)).digest('base64url');
  const attempts = new Map();
  const recent = (key) => (attempts.get(key) ?? []).filter((t) => Date.now() - t < 15 * 60000);
  const forget = (key, time) => {
    const left = recent(key).filter((t) => t !== time);
    if (left.length) attempts.set(key, left);
    else attempts.delete(key);
  };
  // One IPv6 customer usually controls a whole /64, so count that as one address.
  const address = (ip = '') => (ip.includes(':') && !ip.includes('.') ? ip.split(':').slice(0, 4).join(':') : ip);
  // After many failures everywhere, sign-ins go through one at a time, which bounds the total guess rate.
  let line = Promise.resolve();
  let queued = 0;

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
    async login(req, res) {
      const ip = address(req.ip);
      const time = Date.now() + Math.random();
      if (recent(ip).length >= 10) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
      // Counted before any waiting, so parallel guesses cannot slip under the limit. A correct password is taken back out.
      const busy = recent('all').length >= 100;
      for (const key of [ip, 'all']) attempts.set(key, [...recent(key), time].slice(-200));
      if (busy) {
        if (queued >= 20) return res.status(429).json({ error: 'Sign-in is busy. Try again in a minute.' });
        queued += 1;
        line = line.then(() => new Promise((resolve) => { setTimeout(resolve, 500); }));
        await line;
        queued -= 1;
      }
      if (typeof req.body?.password !== 'string' || !same(req.body.password, password)) return res.status(401).json({ error: 'That password is not right.' });
      for (const key of [ip, 'all']) forget(key, time);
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
