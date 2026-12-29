import test from 'node:test';
import assert from 'node:assert/strict';
import { addressKey } from '../server/auth.js';
import { createApp } from '../server/app.js';
import { memoryStore } from '../server/store.js';
import { stubLlm } from './stub.js';

const brief = { occasion: 'Diwali', budget: 100000, targetRoas: 2.5, product: 'all', market: 'market-1' };
async function serve(t, options = {}) {
  const app = createApp({ store: memoryStore(), llm: stubLlm({ questions: 1 }), password: 'right', secret: 's', runOptions: { dayMs: 1 }, ...options });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const call = async (path, body, headers = {}) => {
    const response = await fetch(base + path, body === undefined ? { headers: { cookie } } : { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return { status: response.status, body: await response.json().catch(() => null), headers: response.headers };
  };
  return { call, setCookie: (c) => { cookie = c; } };
}

test('nothing is readable without the password, and guesses are limited', async (t) => {
  const { call, setCookie } = await serve(t);
  for (const path of ['/api/runs', '/api/meta', '/api/lessons', '/api/news', '/api/runs/recorded', '/api/runs/recorded/review', '/api/products/mogra/image']) assert.equal((await call(path)).status, 401, path);
  assert.equal((await call('/api/runs', brief)).status, 401);
  setCookie(`session=${Date.now() + 1e6}.forged`);
  assert.equal((await call('/api/runs')).status, 401);
  assert.equal((await call('/api/login', { password: ['right'] })).status, 401);
  for (let i = 0; i < 29; i += 1) await call('/api/login', { password: 'wrong' });
  assert.equal((await call('/api/login', { password: 'right' })).status, 429);
});

test('IPv6 addresses in one /64 share a limit, however they are written', () => {
  const same = ['2001:db8::1', '2001:db8:0:0:a:b:c:d', '2001:0db8::a:b:c:d', '2001:db8::1%eth0'];
  assert.equal(new Set(same.map(addressKey)).size, 1);
  assert.notEqual(addressKey('2001:db8:0:1::1'), addressKey('2001:db8::1'));
  assert.equal(addressKey('::ffff:10.0.0.1'), '10.0.0.1');
});

test('parallel guesses cannot get past the limit', async (t) => {
  const { call } = await serve(t);
  const results = await Promise.all(Array.from({ length: 60 }, () => call('/api/login', { password: 'wrong' })));
  assert.equal(results.filter((r) => r.status === 401).length, 30);
});

test('many failed guesses elsewhere do not lock out the right password', async (t) => {
  const { call } = await serve(t);
  for (let i = 0; i < 110; i += 1) await call('/api/login', { password: 'wrong' }, { 'x-forwarded-for': `10.0.0.${i}` });
  assert.equal((await call('/api/login', { password: 'right' }, { 'x-forwarded-for': '10.1.1.1' })).status, 200);
});

test('a campaign can be started, answered, read and is limited to one at a time', async (t) => {
  const { call } = await serve(t);
  const login = await call('/api/login', { password: 'right' });
  assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
  const https = await call('/api/login', { password: 'right' }, { 'x-forwarded-host': 'demo.example' });
  assert.match(https.headers.get('set-cookie'), /; Secure/);
  for (const bad of [{ budget: 5 }, { budget: '100000' }, { targetRoas: 99 }, { product: 'x' }, { market: 'x' }, { occasion: '' }, { notes: 'x'.repeat(601) }]) {
    assert.equal((await call('/api/runs', { ...brief, ...bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal((await call('/api/runs', brief, { 'content-type': 'text/plain' })).status, 415);
  const both = await Promise.all([call('/api/runs', brief), call('/api/runs', brief)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
  const { id } = both.find((r) => r.status === 201).body;
  let state;
  for (let i = 0; i < 100 && !state?.run.question; i += 1) { state = (await call(`/api/runs/${id}`)).body; await new Promise((r) => { setTimeout(r, 10); }); }
  assert.equal((await call(`/api/runs/${id}/messages`, { questionId: 'old', answers: ['x'] })).status, 400);
  assert.equal((await call(`/api/runs/${id}/messages`, { questionId: state.run.question.id, answers: ['Students'] })).status, 200);
  for (let i = 0; i < 300 && state.run.status !== 'done'; i += 1) { state = (await call(`/api/runs/${id}`)).body; await new Promise((r) => { setTimeout(r, 10); }); }
  assert.equal(state.run.status, 'done');
  assert.equal(state.run.seed, undefined);
  const last = state.events.at(-1).seq;
  assert.equal((await call(`/api/runs/${id}?after=${last}`)).body.events.length, 0);
  assert.equal((await call(`/api/runs/${id}/ads/${state.run.ads[0].id}/image`)).status, 404);
  assert.equal((await call(`/api/runs/${id}/pause`, {})).status, 409);
  assert.equal((await call('/api/runs/none')).status, 404);
  assert.equal((await call('/api/lessons')).body.lessons.length, 1);
});

test('the news and the campaign library are available after signing in', async (t) => {
  const items = [{ id: 'N1', title: 'A campaign', summary: '', url: 'https://news.example/1', source: 'News', at: 1 }];
  const { call } = await serve(t, { news: async () => ({ checkedAt: 1, items }) });
  await call('/api/login', { password: 'right' });
  assert.deepEqual((await call('/api/news')).body, { checkedAt: 1, items });
  assert.ok((await call('/api/meta')).body.campaigns.length >= 30);
});

test('the founder reviews a finished campaign, and the next one uses it', async (t) => {
  const llm = stubLlm({ questions: 0 });
  const { call } = await serve(t, { llm });
  await call('/api/login', { password: 'right' });
  const play = async () => {
    const { id } = (await call('/api/runs', brief)).body;
    let run;
    for (let i = 0; i < 300 && run?.status !== 'done'; i += 1) { run = (await call(`/api/runs/${id}`)).body.run; await new Promise((r) => { setTimeout(r, 10); }); }
    await new Promise((r) => { setTimeout(r, 30); });
    return run;
  };
  const started = (await call('/api/runs', brief)).body.id;
  assert.equal((await call(`/api/runs/${started}/review`)).status, 409, 'not while it is running');
  await call(`/api/runs/${started}/stop`, {});
  await new Promise((r) => { setTimeout(r, 50); });

  const run = await play();
  const path = `/api/runs/${run.id}/review`;
  const { items } = (await call(path)).body;
  assert.deepEqual(items.map((i) => i.kind), ['lesson', ...Array(8).fill('ad'), 'campaign']);
  const [saved] = run.lessons;
  assert.equal((await call(path, { target: 'nope', verdict: 'agree' })).status, 404);
  assert.equal((await call(path, { target: saved.id, verdict: 'maybe' })).status, 400);
  assert.match((await call(path, { target: saved.id, verdict: 'disagree', reason: '  ' })).body.error, /why/);
  assert.equal((await call('/api/runs/none/review', { target: 'x', verdict: 'agree' })).status, 404);

  assert.equal((await call(path, { target: saved.id, verdict: 'disagree', reason: 'त्योहार का असर था' })).status, 200);
  await call(path, { target: run.ads[0].id, verdict: 'agree' });
  await call(path, { target: run.ads[1].id, verdict: 'agree' });
  await call(path, { target: run.ads[1].id, verdict: null });
  const after = (await call(path, { target: 'campaign', reason: 'Teach before you sell' })).body.items;
  assert.deepEqual(after.filter((i) => i.review).map((i) => i.target), [saved.id, run.ads[0].id, 'campaign']);
  assert.equal((await call('/api/lessons')).body.lessons[0].yours, 'disagree');

  llm.prompts.length = 0;
  const next = await play();
  const lead = llm.prompts.filter((p) => p.role === 'lead');
  assert.ok(lead.length && lead.every((p) => p.text.includes('त्योहार का असर था') && p.text.includes('Teach before you sell')));
  assert.ok(llm.prompts.every((p) => !p.text.includes('Contradiction works (medium confidence')));
  const [again] = (await call(`/api/runs/${next.id}/review`)).body.items;
  assert.equal(again.review, null);
  assert.equal(again.earlier.reason, 'त्योहार का असर था');
});
