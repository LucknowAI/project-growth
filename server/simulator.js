// The simulated customers. Nothing in this file may reach an agent's prompt:
// agents only ever receive the daily results that simulateDay returns.
import { AUDIENCES, STYLES, LIMITS, brand } from './config.js';
import { summarise } from './metrics.js';

export const BASE = { cpm: 270, ctr: 0.015, cvr: 0.02, price: 1499, reachPool: 80000, fatigue: 0.4 };
const SHARE = { '18-24': 0.3, '25-34': 0.4, '35-44': 0.2, '45+': 0.1 };
const IN_TARGET = 0.85; // the rest of delivery spills over to the other age groups

export function hash(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
export function rng(seed) {
  let a = hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const normal = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
function poisson(r, mean) {
  if (mean <= 0) return 0;
  if (mean > 60) return Math.max(0, Math.round(mean + Math.sqrt(mean) * normal(r)));
  const limit = Math.exp(-mean);
  let k = 0;
  let p = r();
  while (p > limit) { k += 1; p *= r(); }
  return k;
}

export function createMarket(seed) {
  const r = rng(`market:${seed}`);
  const table = (rows, spread, lo, hi) => Object.fromEntries(rows.map((row) => [row,
    Object.fromEntries(AUDIENCES.map((a) => [a, clamp(Math.exp(normal(r) * spread), lo, hi)]))]));
  return {
    taste: table(STYLES.map((s) => s.id), 0.5, 0.4, 2.6),
    affinity: table(brand.products.map((p) => p.id), 0.15, 0.75, 1.3),
  };
}

const priceOf = (id) => brand.products.find((p) => p.id === id).price;
function blend(row, audience) {
  let spill = 0;
  let share = 0;
  for (const a of AUDIENCES) if (a !== audience) { spill += SHARE[a] * row[a]; share += SHARE[a]; }
  return IN_TARGET * row[audience] + (1 - IN_TARGET) * (spill / share);
}
const wordingEffect = (score) => clamp(1 + ((score ?? 6) - 6) * 0.07, 0.65, 1.28);

/** Long-run click and purchase rates for an ad, before fatigue. */
export function trueRates(market, ad) {
  return {
    ctr: BASE.ctr * blend(market.taste[ad.style], ad.audience) * wordingEffect(ad.wording),
    cvr: BASE.cvr * (BASE.price / priceOf(ad.product)) * blend(market.affinity[ad.product], ad.audience),
  };
}
export function trueRoas(market, ad) {
  const { ctr, cvr } = trueRates(market, ad);
  return (1000 / BASE.cpm) * ctr * cvr * priceOf(ad.product);
}

export function simulateDay({ market, ad, spend, seenBefore, seed, day }) {
  const r = rng(`${seed}:${ad.id}:${day}`);
  const impressions = Math.round((spend / BASE.cpm) * 1000);
  const tired = Math.exp(-BASE.fatigue * Math.max(0, (seenBefore + impressions / 2) / BASE.reachPool - 1));
  const { ctr, cvr } = trueRates(market, ad);
  const clicks = Math.min(impressions, poisson(r, impressions * ctr * tired));
  const purchases = Math.min(clicks, poisson(r, clicks * cvr));
  return { day, spend, impressions, clicks, purchases, value: purchases * priceOf(ad.product) };
}
/** Average times each person reached has seen the ad. */
export const frequency = (seen) => (seen ? seen / (BASE.reachPool * (1 - Math.exp(-seen / BASE.reachPool))) : null);

/** Caps every share at max and hands the excess to the other running ads. */
export function capShares(weights, max = LIMITS.maxAdShare) {
  let shares = weights.map((w) => w / (weights.reduce((a, b) => a + b, 0) || 1));
  for (let i = 0; i < weights.length; i += 1) {
    const over = shares.map((s) => s >= max - 1e-9);
    const excess = shares.reduce((a, s) => a + Math.max(0, s - max), 0);
    if (excess < 1e-9) break;
    const room = shares.reduce((a, s, j) => a + (over[j] ? 0 : s), 0);
    if (!room) break;
    shares = shares.map((s, j) => (over[j] ? max : s + (excess * s) / room));
  }
  return shares;
}

// Results so far, pulled towards an average ad worth 3 purchases, so a lucky start counts for less.
const PRIOR = { purchases: 3, spend: 2700 };
const score = (t) => (t.value + PRIOR.purchases * BASE.price) / (t.spend + PRIOR.spend);

/**
 * The budget rule. ads: [{ days, stopped }]. Day 2 only moves budget; day 4 may also stop weak ads.
 * Two ads always keep running, because one ad may not take more than half the budget.
 */
export function budgetRule(ads, day) {
  const totals = ads.map((a) => summarise(a.days));
  const scores = totals.map(score);
  const best = Math.max(...scores.filter((_, i) => !ads[i].stopped));
  const stopped = ads.map((a) => a.stopped);
  if (day >= 4) {
    const weakest = scores.map((s, i) => [s, i]).sort((a, b) => a[0] - b[0]);
    for (const [s, i] of weakest) {
      const running = stopped.filter((x) => !x).length;
      if (!stopped[i] && running > 2 && s < 0.55 * best && totals[i].spend >= LIMITS.minSpendToStop) stopped[i] = true;
    }
  }
  const shares = capShares(scores.map((s, i) => (stopped[i] ? 0 : (s / best) ** 3)));
  return { shares, stopped, scores };
}

/** Chance that each ad is the best of those running, given results so far. */
export function chanceBest(ads, draws = 1500) {
  const r = rng(`chance:${ads.map((a) => `${a.id}${a.days.length}`)}`);
  const totals = ads.map((a) => summarise(a.days));
  const wins = ads.map(() => 0);
  for (let n = 0; n < draws; n += 1) {
    let top = -1;
    let at = -1;
    ads.forEach((a, i) => {
      if (a.stopped) return;
      const shape = totals[i].purchases + PRIOR.purchases;
      const cube = 1 - 1 / (9 * shape) + normal(r) / Math.sqrt(9 * shape); // Wilson-Hilferty gamma draw
      const draw = ((shape * Math.max(0, cube) ** 3) / (totals[i].spend + PRIOR.spend)) * priceOf(a.product);
      if (draw > top) { top = draw; at = i; }
    });
    wins[at] += 1;
  }
  return wins.map((w) => w / draws);
}

/** Splits an amount into whole rupees by share, never exceeding the amount. */
export function splitBudget(amount, shares) {
  const parts = shares.map((s) => Math.floor(amount * s));
  const top = shares.indexOf(Math.max(...shares));
  const left = Math.floor(amount) - parts.reduce((a, b) => a + b, 0);
  if (left > 0 && left < shares.length) {
    const room = shares.findIndex((s, i) => s > 0 && parts[i] + left <= Math.floor(amount * LIMITS.maxAdShare));
    parts[room >= 0 ? room : top] += room >= 0 ? left : 0;
  }
  return parts;
}

/** Plays one round with no agents involved. Used for the random comparison and for tests. */
export function playRound({ market, ads, budget, seed, rule = true, firstDay = 1 }) {
  const state = ads.map((ad) => ({ ...ad, days: [], stopped: false, seen: ad.seen ?? 0 }));
  let shares = state.map(() => 1 / state.length);
  for (let d = 1; d <= 7; d += 1) {
    const spend = splitBudget(budget / 7, shares);
    state.forEach((ad, i) => {
      if (!spend[i]) return;
      const result = simulateDay({ market, ad, spend: spend[i], seenBefore: ad.seen, seed, day: firstDay + d - 1 });
      ad.days.push(result);
      ad.seen += result.impressions;
    });
    if (rule && (d === 2 || d === 4)) {
      const next = budgetRule(state, d);
      shares = next.shares;
      state.forEach((ad, i) => { ad.stopped = next.stopped[i]; });
    }
  }
  return state;
}

export function pickRandom(list, n, r) {
  const pool = [...list];
  return Array.from({ length: Math.min(n, pool.length) }, () => pool.splice(Math.floor(r() * pool.length), 1)[0]);
}

/**
 * The agents' picks against random picks from the same ideas, same rule, same customers.
 * Both sides are replayed with fresh luck so one lucky day does not decide it.
 */
export function compareWithRandom({ market, rounds, seed, repeats = 200 }) {
  const r = rng(`compare:${seed}`);
  const play = (choose, n) => {
    const days = rounds.flatMap((round, i) => playRound({
      market, ads: choose(round), budget: round.budget, seed: `${seed}:${n}:${i}`, firstDay: i * 7 + 1,
    }).flatMap((a) => a.days));
    return summarise(days).roas;
  };
  const agents = [];
  const random = [];
  for (let n = 0; n < repeats; n += 1) {
    agents.push(play((round) => round.picked, n));
    random.push(play((round) => pickRandom(round.pool, round.picked.length, r), n));
  }
  const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
  return { agents: mean(agents), random: mean(random), winRate: agents.filter((a, i) => a > random[i]).length / repeats, repeats };
}

/** Marks a lesson against the hidden tastes: right, wrong or unclear. */
export function checkLesson(market, lesson) {
  const row = market.taste[lesson.style];
  if (!row) return 'unclear';
  const value = (id) => (AUDIENCES.includes(lesson.audience)
    ? market.taste[id][lesson.audience]
    : AUDIENCES.reduce((t, a) => t + SHARE[a] * market.taste[id][a], 0));
  const others = STYLES.map((s) => s.id).filter((id) => id !== lesson.style);
  const against = market.taste[lesson.versus] && lesson.versus !== lesson.style
    ? value(lesson.versus)
    : others.reduce((t, id) => t + value(id), 0) / others.length;
  const gap = value(lesson.style) / against - 1;
  if (Math.abs(gap) < 0.05) return 'unclear';
  return (gap > 0) === (lesson.direction === 'better') ? 'right' : 'wrong';
}

/** Past ads for this market, in Meta's per-ad layout, summarised. */
export function pastAds(marketSeed) {
  const market = createMarket(marketSeed);
  const r = rng(`past:${marketSeed}`);
  const cells = STYLES.flatMap((s) => AUDIENCES.map((audience) => ({ style: s.id, audience })));
  return pickRandom(cells, 12, r).map((cell, i) => {
    const ad = { ...cell, id: `P${i + 1}`, product: brand.products[Math.floor(r() * 3)].id, wording: 4 + Math.round(r() * 4) };
    let seen = 0;
    const days = Array.from({ length: 14 }, (_, d) => {
      const day = simulateDay({ market, ad, spend: 600, seenBefore: seen, seed: `past:${marketSeed}`, day: d + 1 });
      seen += day.impressions;
      return day;
    });
    return { id: ad.id, style: ad.style, audience: ad.audience, product: ad.product, ...summarise(days) };
  });
}
