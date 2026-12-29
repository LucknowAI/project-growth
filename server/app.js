import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { z } from 'zod';
import { AUDIENCES, CREATIVES, LIMITS, MARKETS, MODELS, STYLES, brand, campaigns, competitors } from './config.js';
import { Run, STEPS } from './engine.js';
import { createAuth } from './auth.js';
import { CHANGES, reviewItems, verdictOn } from './founder.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const text = (max) => z.string().trim().max(max);

const newRun = z.object({
  occasion: text(60).min(2),
  budget: z.number().int().min(20000).max(1000000),
  targetRoas: z.number().min(1).max(10),
  product: z.enum(['all', ...brand.products.map((p) => p.id)]),
  market: z.enum(MARKETS.map((m) => m.id)),
  notes: text(600).default(''),
});
const message = z.object({ questionId: z.string().max(64).optional(), answers: z.array(text(400)).max(3).optional(), text: text(600).optional() });
const review = z.object({
  target: text(64).min(1),
  verdict: z.enum(['agree', 'disagree']).nullable().default(null),
  change: z.enum(Object.keys(CHANGES)).nullable().default(null),
  reason: text(400).default(''),
});

function loadRecorded() {
  try {
    const { run, events, images } = JSON.parse(fs.readFileSync(path.join(root, 'data/recorded/run.json'), 'utf8'));
    return { run: { ...run, id: 'recorded', recorded: true }, events, images };
  } catch (error) {
    if (error.code !== 'ENOENT') console.error(`[recorded] ${error.message}`);
    return null;
  }
}

export function createApp({ store, llm, password, secret, news = async () => ({ checkedAt: null, items: [] }), runOptions = {} }) {
  const app = express();
  const auth = createAuth({ password, secret });
  const recorded = loadRecorded();
  let active = null;
  let finished = Promise.resolve();
  let starting = false;

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Robots-Tag': 'noindex',
    });
    if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
    next();
  });
  app.use(express.json({ limit: '20kb' }));

  let health = { at: 0, ok: null };
  app.get('/healthz', async (req, res) => {
    if (Date.now() - health.at > 5000) {
      health = { at: Date.now(), ok: store.ping().then(() => true, (error) => { console.error(`[health] ${error.message}`); return false; }) };
    }
    const ok = await health.ok;
    res.status(ok ? 200 : 503).json({ ok });
  });

  const api = express.Router();
  api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  // JSON only, so another site cannot post a plain form with the user's cookie.
  api.use((req, res, next) => (req.method === 'POST' && !req.is('application/json') ? res.status(415).json({ error: 'Send JSON.' }) : next()));
  api.post('/login', auth.login);
  api.post('/logout', auth.logout);
  api.use(auth.require);

  const lookup = async (id) => {
    if (id === 'recorded') return recorded?.run ?? null;
    return active?.id === id ? active.snapshot() : store.getRun(id);
  };
  const parse = (schema, req, res) => {
    const result = schema.safeParse(req.body ?? {});
    if (result.success) return result.data;
    const issue = result.error.issues[0];
    res.status(400).json({ error: `Check ${issue.path[0] ?? 'the form'}: ${issue.message}` });
    return null;
  };

  api.get('/meta', (req, res) => res.json({
    brand, campaigns, competitors, audiences: AUDIENCES, styles: STYLES.map(({ id, name }) => ({ id, name })), markets: MARKETS.map(({ id, name }) => ({ id, name })), steps: STEPS,
    creatives: CREATIVES.map((c) => ({ id: c.id, name: c.style.name, model: MODELS[c.role].model })),
    models: Object.fromEntries(['lead', 'researcher', 'analyst', 'critic', 'panel'].map((r) => [r, MODELS[r].model])),
    historySaved: store.kind === 'mysql', limits: LIMITS,
  }));

  api.get('/news', async (req, res) => res.json(await news()));

  api.get('/runs', async (req, res) => {
    const runs = await store.listRuns();
    const rows = active ? [active.snapshot(), ...runs.filter((r) => r.id !== active.id)] : runs;
    res.json({
      runs: [...rows, ...(recorded ? [recorded.run] : [])].map(({ id, brief, status, round, step, totals, startedAt, endedAt, result, recorded: isRecorded }) => ({
        id, brief, status, round, step, totals, startedAt, endedAt, comparison: result?.comparison ?? null, recorded: isRecorded ?? false,
      })),
    });
  });

  api.post('/runs', async (req, res) => {
    const brief = parse(newRun, req, res);
    if (!brief) return;
    if (active || starting) return void res.status(409).json({ error: 'Another campaign is running. Stop it or wait for it to finish.' });
    starting = true; // set before the first await, so two requests cannot both start a run
    try {
      if (await store.countRunsSince(Date.now() - 24 * 3600 * 1000) >= LIMITS.runsPerDay) {
        return void res.status(429).json({ error: `The limit of ${LIMITS.runsPerDay} campaigns in 24 hours has been reached.` });
      }
      const reviews = await store.listReviews(brief.market);
      const verdict = verdictOn(reviews);
      const lessons = (await store.listLessons(brief.market)).filter((l) => verdict(l)?.verdict !== 'disagree').slice(0, 12).map(({ check, ...lesson }) => lesson); // agents never see the check
      const run = new Run({ brief, llm, store, lessons, reviews, news, ...runOptions });
      active = run;
      finished = run.start().catch((error) => console.error('[run]', error)).finally(() => { if (active === run) active = null; });
      res.status(201).json({ id: run.id });
    } finally {
      starting = false;
    }
  });

  api.get('/runs/:id', async (req, res) => {
    const run = await lookup(req.params.id);
    if (!run) return res.status(404).json({ error: 'Campaign not found.' });
    const after = Math.max(0, Number.parseInt(req.query.after, 10) || 0);
    let events;
    if (run.recorded) events = recorded.events.filter((e) => e.seq > after);
    else if (active?.id === run.id) events = active.events.filter((e) => e.seq > after);
    else events = await store.getEvents(run.id, after);
    return res.json({ run, events, now: Date.now() });
  });

  api.get('/runs/:id/ads/:adId/image', async (req, res) => {
    const { id, adId } = req.params;
    if (id === 'recorded') {
      const file = recorded?.images?.[adId];
      return file ? res.set('Cache-Control', 'private, max-age=86400').sendFile(path.join(root, 'data/recorded', path.basename(file))) : res.sendStatus(404);
    }
    const image = await store.getImage(id, adId);
    if (!image) return res.sendStatus(404);
    return res.set('Cache-Control', 'private, max-age=86400').type(image.type).send(image.bytes);
  });
  api.get('/products/:id/image', (req, res) => {
    if (!brand.products.some((p) => p.id === req.params.id)) return res.sendStatus(404);
    return res.set('Cache-Control', 'private, max-age=86400').sendFile(path.join(root, 'data/products', `${req.params.id}.jpg`));
  });

  const live = (req, res) => {
    if (active?.id === req.params.id) return active;
    res.status(409).json({ error: 'This campaign is no longer running.' });
    return null;
  };
  for (const action of ['pause', 'resume', 'stop']) {
    api.post(`/runs/:id/${action}`, (req, res) => {
      const run = live(req, res);
      if (!run) return;
      if (action === 'stop') run.stop();
      else run[action]();
      res.json({ ok: true });
    });
  }
  api.post('/runs/:id/messages', (req, res) => {
    const body = parse(message, req, res);
    const run = body && live(req, res);
    if (!run) return;
    if (!run.receive(body)) return void res.status(400).json({ error: 'That could not be sent. The question may have closed, or the campaign has all the messages it can take.' });
    res.json({ ok: true });
  });

  // --- The founder's review of a finished campaign ---
  const reviewable = async (req, res) => {
    const run = await lookup(req.params.id);
    if (!run) res.status(404).json({ error: 'Campaign not found.' });
    else if (run.status !== 'done') res.status(409).json({ error: 'You can review a campaign once it has finished.' });
    else return run;
    return null;
  };
  const reviewView = async (run) => {
    const [own, all] = await Promise.all([store.getReviews(run.id), store.listReviews(run.brief.market)]);
    const others = all.filter((r) => r.runId !== run.id);
    return { items: reviewItems(run).map((item) => ({
      ...item, review: own.find((r) => r.target === item.target) ?? null,
      earlier: item.kind === 'lesson' ? others.find((r) => r.claim === item.claim) ?? null : null,
    })) };
  };
  api.get('/runs/:id/review', async (req, res) => {
    const run = await reviewable(req, res);
    if (run) res.json(await reviewView(run));
  });
  api.post('/runs/:id/review', async (req, res) => {
    const body = parse(review, req, res);
    const run = body && await reviewable(req, res);
    if (!run) return;
    const item = reviewItems(run).find((i) => i.target === body.target);
    if (!item) return void res.status(404).json({ error: 'That is not part of this campaign.' });
    const { verdict, reason } = body;
    if (verdict === 'disagree' && !reason) return void res.status(400).json({ error: 'Say why you disagree, so the team can learn from it.' });
    if (item.kind === 'campaign' ? !reason : !verdict) await store.deleteReview(run.id, item.target);
    else {
      await store.saveReview({
        ...item, runId: run.id, market: run.brief.market, at: Date.now(), reason,
        verdict: item.kind === 'campaign' ? null : verdict, change: item.kind === 'ad' ? body.change : null,
      });
    }
    res.json(await reviewView(run));
  });

  api.get('/lessons', async (req, res) => {
    const [lessons, reviews] = await Promise.all([store.listLessons(), store.listReviews()]);
    const byMarket = {};
    const verdict = (l) => (byMarket[l.market] ??= verdictOn(reviews.filter((r) => r.market === l.market)))(l)?.verdict ?? null;
    res.json({ lessons: lessons.map((l) => ({ ...l, yours: verdict(l) })) });
  });
  api.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use('/api', api);

  const dist = path.join(root, 'dist');
  app.use(express.static(dist, { index: false, setHeaders: (res, file) => { if (file.includes(`${path.sep}assets${path.sep}`)) res.set('Cache-Control', 'public, max-age=31536000, immutable'); } }));
  app.get('/{*path}', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(dist, 'index.html')));

  app.use((error, req, res, next) => { // eslint-disable-line no-unused-vars
    const bad = error.type === 'entity.parse.failed' || error.type === 'entity.too.large';
    if (!bad) console.error(`[http] ${req.method} ${req.path}:`, error);
    if (res.headersSent) return res.end();
    return res.status(bad ? 400 : 500).json({ error: bad ? 'That request could not be read.' : 'Something went wrong. Try again.' });
  });

  app.locals.stopActive = async () => { if (active) { active.stop('interrupted'); await finished; await store.flush(); } };
  return app;
}
