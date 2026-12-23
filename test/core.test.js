import test from 'node:test';
import assert from 'node:assert/strict';
import { summarise } from '../server/metrics.js';
import { checkIdea, checkPicks } from '../server/rules.js';
import { budgetRule, capShares, checkLesson, compareWithRandom, createMarket, pickRandom, playRound, rng, splitBudget } from '../server/simulator.js';
import { AUDIENCES, STYLES, brand } from '../server/config.js';

const idea = (over = {}) => ({ headline: 'Skip the roses', text: 'Mogra, at dusk. ₹1,299', product: 'mogra', audience: '18-24', facts: ['B1', 'M1'], ...over });

test('metrics match worked examples and leave undefined ratios empty', () => {
  const t = summarise([{ spend: 1000, impressions: 4000, clicks: 50, purchases: 2, value: 3000 }, { spend: 500, impressions: 1000, clicks: 10, purchases: 1, value: 1500 }]);
  assert.deepEqual([t.roas, t.cac, t.ctr, t.cpc], [3, 500, 0.012, 25]);
  const none = summarise([]);
  assert.deepEqual([none.roas, none.cac, none.ctr, none.cpc], [null, null, null, null]);
  const unsold = summarise([{ spend: 100, impressions: 10, clicks: 0, purchases: 0, value: 0 }]);
  assert.deepEqual([unsold.roas, unsold.cac, unsold.cpc], [0, null, null]);
});

test('ideas that break a rule are caught', () => {
  assert.deepEqual(checkIdea(idea()), []);
  assert.deepEqual(checkIdea(idea({ text: 'Shipped across India. Walked by the sea before dinner.' })), []);
  const bad = [{ product: 'chanel' }, { text: 'Lasts all day' }, { text: 'Stays for 12 hours' }, { text: 'Now 20% off' }, { text: 'Only ₹999' }, { text: 'Smoky oudh' },
    { text: 'Better than Fogg' }, { text: 'As loved as Surf Excel' }, { text: 'Sweeter than Cadbury' }, { text: 'Visit scent.example now' }, { text: 'Call 98765 43210' }, { headline: 'Just do it, with mogra' }, { headline: 'Daag, achhe hain!' }, { text: 'Our bestseller' }, { text: 'Calms anxiety' }, { text: 'Delivered across India before the 14th' }, { facts: ['K1'] }, { headline: 'x'.repeat(71) }, { text: ' ' }, { audience: 'teens' }];
  for (const change of bad) assert.ok(checkIdea(idea(change)).length, JSON.stringify(change));
});

test('the Lead must pick four different ads that exist, keeping one at most', () => {
  const pool = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(checkPicks(['a', 'b', 'c', 'x'], pool, ['x', 'y']), []);
  for (const picks of [['a', 'b', 'c'], ['a', 'a', 'b', 'c'], ['a', 'b', 'c', 'z'], ['a', 'b', 'x', 'y']]) assert.ok(checkPicks(picks, pool, ['x', 'y']).length);
});

test('money is never overspent and no ad gets more than half', () => {
  const r = rng('split');
  for (let i = 0; i < 500; i += 1) {
    const amount = 100 + Math.floor(r() * 50000);
    const shares = capShares(Array.from({ length: 4 }, (_, j) => (j < 2 ? 0.01 + r() : r() * (r() > 0.5))));
    assert.ok(Math.abs(shares.reduce((a, b) => a + b, 0) - 1) < 1e-6);
    assert.ok(Math.max(...shares) <= 0.5 + 1e-9);
    const parts = splitBudget(amount, shares);
    assert.ok(parts.reduce((a, b) => a + b, 0) <= amount);
    assert.ok(parts.every((p) => p >= 0 && p <= amount / 2));
  }
});

const pool = (r) => STYLES.flatMap((s) => [0, 1].map((i) => ({ id: `${s.id}${i}`, style: s.id, audience: AUDIENCES[Math.floor(r() * 4)], product: brand.products[Math.floor(r() * 3)].id, wording: 5 })));

test('the budget rule stops nothing before day 4 and always leaves two ads running', () => {
  const day = (purchases) => ({ day: 1, spend: 9000, impressions: 30000, clicks: 400, purchases, value: purchases * 1499 });
  const ads = [30, 0, 0, 0].map((p) => ({ days: [day(p)], stopped: false }));
  assert.ok(budgetRule(ads, 2).stopped.every((s) => !s));
  assert.equal(budgetRule(ads, 4).stopped.filter((s) => !s).length, 2);
  const cheap = ads.map((a) => ({ ...a, days: a.days.map((d) => ({ ...d, spend: 1000 })) }));
  assert.ok(budgetRule(cheap, 4).stopped.every((s) => !s), 'too little spent to stop');
});

test('the same seed repeats exactly, and the budget rule beats an even split in most campaigns', () => {
  const play = (seed, rule) => {
    const r = rng(seed);
    const ads = pickRandom(pool(r), 4, r);
    return playRound({ market: createMarket(seed), ads, budget: 50000, seed, rule }).flatMap((a) => a.days);
  };
  assert.deepEqual(play('a', true), play('a', true));
  let wins = 0;
  for (let i = 0; i < 400; i += 1) {
    const days = play(`m${i}`, true);
    assert.ok(summarise(days).spend <= 50000);
    if (summarise(days).roas > summarise(play(`m${i}`, false)).roas) wins += 1;
  }
  assert.ok(wins > 260, `won ${wins} of 400`);
});

test('the random comparison is fair: random picks do not beat random picks', () => {
  const r = rng('fair');
  let total = 0;
  for (let i = 0; i < 30; i += 1) {
    const ideas = pool(r);
    const rounds = [40000, 60000].map((budget) => ({ pool: ideas, picked: pickRandom(ideas, 4, r), budget }));
    const c = compareWithRandom({ market: createMarket(`f${i}`), rounds, seed: i, repeats: 40 });
    total += c.agents / c.random - 1;
  }
  assert.ok(Math.abs(total / 30) < 0.08, `bias ${total / 30}`);
});

test('lessons are marked against the hidden tastes', () => {
  const market = createMarket('x');
  const flat = Object.fromEntries(STYLES.map((s) => [s.id, Object.fromEntries(AUDIENCES.map((a) => [a, 1]))]));
  market.taste = { ...flat, rhyme: { ...flat.rhyme, '18-24': 1.5 } };
  const lesson = { style: 'rhyme', audience: '18-24', direction: 'better', versus: 'average' };
  assert.equal(checkLesson(market, lesson), 'right');
  assert.equal(checkLesson(market, { ...lesson, direction: 'worse' }), 'wrong');
  assert.equal(checkLesson(market, { ...lesson, audience: '45+' }), 'unclear');
  assert.equal(checkLesson(market, { ...lesson, audience: 'all', versus: 'gifting' }), 'right');
});
