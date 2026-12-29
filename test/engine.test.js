import test from 'node:test';
import assert from 'node:assert/strict';
import { Run } from '../server/engine.js';
import { memoryStore } from '../server/store.js';
import { createMarket } from '../server/simulator.js';
import { MARKETS } from '../server/config.js';
import { stubLlm } from './stub.js';

const brief = { occasion: 'Valentine’s Day', budget: 100000, targetRoas: 2.5, product: 'all', market: 'market-1', notes: '' };
const until = async (check, ms = 5000) => {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => { setTimeout(r, 5); }); }
};
const begin = (options, extra = {}) => {
  const llm = stubLlm(options);
  const store = memoryStore();
  const run = new Run({ brief, llm, store, dayMs: 1, seed: 7, ...extra });
  return { run, llm, store, done: run.start() };
};
const answer = async (run) => {
  await until(() => run.view.question);
  assert.ok(run.receive({ questionId: run.view.question.id, answers: ['Students'] }));
};

test('a campaign runs two rounds, spends within budget and records everything', async () => {
  const { run, llm, store, done } = begin();
  await answer(run);
  await done;
  const { view } = run;
  assert.equal(view.status, 'done');
  assert.equal(view.ads.length, 8);
  assert.equal(view.series.length, 14);
  assert.ok(view.totals.spend <= brief.budget && view.totals.spend > brief.budget * 0.99, `spent ${view.totals.spend}`);
  assert.ok(view.ads.every((a) => a.image === 'none'));
  assert.ok(view.result.comparison.random > 0);
  assert.ok(view.lessons.length === 1 && view.lessons[0].check);
  assert.equal(run.events.filter((e) => e.type === 'budget').length, 4);
  assert.ok(run.events.some((e) => e.type === 'rule' && e.text.includes('removed')));
  assert.deepEqual(run.events.map((e) => e.seq), run.events.map((_, i) => i + 1));
  assert.equal((await store.getRun(run.id)).status, 'done');
  assert.ok(llm.prompts.some((p) => p.role === 'lead' && p.text.includes('Who matters most? Students')), 'the answer reaches the Lead');
  assert.ok(Object.values(view.team).every((m) => m.status !== 'working'));
});

test('no prompt or live event contains hidden data', async () => {
  const { run, llm, done } = begin();
  await answer(run);
  await done;
  const market = createMarket(MARKETS[0].seed);
  const secrets = [market.taste, market.affinity].flatMap((t) => Object.values(t)).flatMap((row) => Object.values(row)).filter((v) => String(v).length > 6).map((v) => String(v).slice(0, 6));
  const agentPrompts = llm.prompts.filter((p) => p.role !== 'wording').map((p) => p.text).join('\n');
  const events = JSON.stringify(run.events);
  for (const s of secrets) assert.ok(!agentPrompts.includes(s) && !events.includes(s), s);
  for (const word of ['taste', 'affinity', 'wording', 'simulat', String(MARKETS[0].seed)]) assert.ok(!agentPrompts.toLowerCase().includes(word), word);
  assert.ok(!/"wording"|"check"/.test(events));
});

test('a failed Creative does not end the run', async () => {
  const { run, done } = begin({ failCreative: 'Gifting' });
  await answer(run);
  await done;
  assert.equal(run.view.status, 'done');
  assert.ok(run.events.some((e) => e.text.includes('Gifting did not respond')));
});

test('an invalid choice is repaired after a second failure', async () => {
  const { run, done } = begin({ badPicks: true });
  await answer(run);
  await done;
  assert.equal(run.view.status, 'done');
  const first = run.view.ads.filter((a) => a.round === 1);
  assert.equal(new Set(first.map((a) => a.id)).size, 4);
  assert.ok(run.events.some((e) => e.type === 'rule' && e.text.includes('broke a rule twice')));
});

test('losing the Lead pauses the run, and resuming tries again', async () => {
  const options = { failRole: 'lead' };
  const llm = stubLlm(options);
  const working = stubLlm({ questions: 0 });
  let broken = true;
  const run = new Run({ brief, store: memoryStore(), dayMs: 1, llm: { image: working.image, chat: (role, req) => (broken ? llm : working).chat(role, req) } });
  const done = run.start();
  await until(() => run.view.status === 'paused');
  assert.match(run.view.error, /Lead could not be reached/);
  broken = false;
  run.resume();
  await done;
  assert.equal(run.view.status, 'done');
});

test('pause holds the run, added information reaches the Lead, and stop ends it', async () => {
  const { run, llm, done } = begin({ questions: 0 }, { dayMs: 20 });
  await until(() => run.view.day === 1);
  run.pause();
  await new Promise((r) => { setTimeout(r, 60); });
  const { day } = run.view;
  await new Promise((r) => { setTimeout(r, 200); });
  assert.equal(run.view.day, day);
  run.receive({ text: 'Mogra stock is low' });
  run.resume();
  await until(() => run.events.some((e) => e.round === 2 && e.type === 'ideas'));
  assert.ok(llm.prompts.some((p) => p.role === 'lead' && p.text.includes('Mogra stock is low')));
  run.stop();
  await done;
  assert.equal(run.view.status, 'stopped');
});

test('unanswered opening questions can be skipped', async () => {
  const { run, done } = begin();
  await until(() => run.view.question);
  run.receive({ questionId: run.view.question.id, answers: [] });
  await done;
  assert.equal(run.view.status, 'done');
});

test('running out of credit pauses with a clear reason instead of dropping agents', async () => {
  const working = stubLlm({ questions: 0 });
  let empty = false;
  const run = new Run({ brief, store: memoryStore(), dayMs: 1, llm: { image: working.image, chat: async (role, req) => {
    if (empty && role === 'critic') throw Object.assign(new Error('x'), { account: 'The DeepInfra account is out of credit.' });
    return working.chat(role, req);
  } } });
  empty = true;
  const done = run.start();
  await until(() => run.view.status === 'paused');
  assert.match(run.view.error, /out of credit/);
  empty = false;
  run.resume();
  await done;
  assert.equal(run.view.status, 'done');
  assert.ok(!run.events.some((e) => e.text.includes('Critic did not respond')));
});

test('stop works at once, even while a model is still answering', async () => {
  const working = stubLlm({ questions: 0 });
  const run = new Run({ brief, store: memoryStore(), dayMs: 1, llm: { image: working.image, chat: (role, req) => (role === 'critic' ? new Promise(() => {}) : working.chat(role, req)) } });
  const done = run.start();
  await until(() => run.view.team.critic.status === 'working');
  const at = Date.now();
  run.stop();
  await done;
  assert.ok(Date.now() - at < 200);
  assert.equal(run.view.status, 'stopped');
});

test('a question does not run out while the run is paused', async () => {
  const run = new Run({ brief, llm: stubLlm(), store: memoryStore(), dayMs: 1, kickoffMs: 400 });
  const done = run.start();
  await until(() => run.view.question);
  run.pause();
  await new Promise((r) => { setTimeout(r, 700); });
  assert.ok(run.view.question);
  run.resume();
  await answer(run);
  await done;
  assert.equal(run.view.status, 'done');
});

test('a campaign ends when it reaches the AI cost limit', async () => {
  const working = stubLlm({ questions: 0 });
  const run = new Run({ brief, store: memoryStore(), dayMs: 1, llm: { image: working.image, chat: async (role, req) => ({ ...(await working.chat(role, req)), cost: 0.3 }) } });
  await run.start();
  assert.equal(run.view.status, 'failed');
  assert.match(run.view.error, /cost limit/);
  assert.ok(run.view.cost < 6);
});

test('research reaches the right Creative, and invented sources are dropped', async () => {
  const items = [1, 2].map((n) => ({ id: `N${n}`, title: `Campaign ${n}`, summary: 's', url: `https://news.example/${n}`, source: 'News', at: 1 }));
  const { run, llm, done } = begin({}, { news: async () => ({ items }) });
  await answer(run);
  await done;
  const { data } = run.events.find((e) => e.agent === 'researcher' && e.data?.references);
  assert.deepEqual(data.references.map((r) => r.id), ['C10']);
  assert.deepEqual(data.trends.map((t) => t.trend), ['Brands use voices']);
  assert.equal(data.trends[0].links.length, 2);
  assert.ok(llm.prompts.some((p) => p.role === 'lead' && p.text.includes('crowded: ')));
  const writers = llm.prompts.filter((p) => p.text.includes('You are an advertising copywriter'));
  assert.ok(writers.every((p) => p.text.includes('A stain can be kind') === p.text.includes('Your style is Nostalgia')));
  assert.ok(writers.every((p) => !p.text.includes('Surf Excel')), 'Creatives never see the other brand');
});

test('a campaign still runs when the news cannot be loaded', async () => {
  const { run, done } = begin({}, { news: async () => { throw new Error('offline'); } });
  await answer(run);
  await done;
  assert.equal(run.view.status, 'done');
  assert.ok(run.events.some((e) => e.text.includes('news could not be loaded')));
});

const lesson = { style: 'nostalgia', audience: '18-24', versus: 'rhyme', direction: 'better', text: 'Nostalgia beat Rhyme.', evidence: '9 purchases', confidence: 'low' };
const reviewOf = (l, extra) => ({ runId: 'old', target: 'l1', kind: 'lesson', title: l.text, reading: l.evidence, claim: `${l.style}|${l.audience}|${l.versus}|${l.direction}`, verdict: 'disagree', reason: 'It was the festival week', at: 1, ...extra });
const adReview = { runId: 'old', target: 'R1-01', kind: 'ad', title: 'Old headline', detail: 'Rhyme, ages 18-24', reading: 'Fell short: 1.2x from 9 orders.', verdict: 'disagree', change: 'caption', reason: 'Idea was right, caption was flat', at: 2 };

test('the founder’s views reach every deciding agent in both rounds, and a rejected lesson is not used', async () => {
  const { run, llm, done } = begin({}, { lessons: [lesson], reviews: [adReview, reviewOf(lesson)] });
  await answer(run);
  await done;
  assert.equal(run.view.status, 'done');
  const told = (p) => p.text.includes('Idea was right, caption was flat') && p.text.includes('would change the caption') && p.text.includes('It was the festival week');
  const writers = llm.prompts.filter((p) => p.text.includes('You are an advertising copywriter'));
  assert.equal(writers.length, 10);
  assert.ok(writers.every(told));
  assert.ok(llm.prompts.filter((p) => p.role === 'lead').every(told));
  assert.ok(llm.prompts.every((p) => !p.text.includes('Nostalgia beat Rhyme. (low confidence')), 'not passed on as a lesson');
  assert.ok(llm.prompts.filter((p) => ['critic', 'panel', 'wording', 'analyst'].includes(p.role)).every((p) => !told(p)), 'the reviewers stay independent');
  assert.equal(run.events.find((e) => e.data?.views).data.views.length, 2);
});

test('a rejected claim that comes back is recorded but not used in round 2', async () => {
  const again = { style: 'contradiction', audience: '18-24', versus: 'average', direction: 'better', text: 'Contradiction works', evidence: 'x' };
  const { run, llm, done } = begin({}, { reviews: [reviewOf(again)] });
  await answer(run);
  await done;
  assert.equal(run.view.lessons.length, 1);
  assert.ok(llm.prompts.every((p) => !p.text.includes('Contradiction works (medium confidence')));
});

test('prompts do not mention the founder when nothing has been reviewed', async () => {
  const { run, llm, done } = begin();
  await answer(run);
  await done;
  assert.ok(llm.prompts.every((p) => !p.text.toLowerCase().includes('founder')));
});
