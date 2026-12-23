import test from 'node:test';
import assert from 'node:assert/strict';
import { createNews, parseFeed } from '../server/news.js';
import { campaigns, STYLES } from '../server/config.js';

const now = Date.parse('2026-12-23T12:00:00Z');
const item = (title, over = {}) => `<item><title><![CDATA[${title}]]></title><link>${over.link ?? 'https://a.example/x'}</link><description>${over.text ?? 'A new campaign'}</description><pubDate>${over.date ?? 'Wed, 23 Dec 2026 10:00:00 +0530'}</pubDate></item>`;

test('feed items are cleaned, and unrelated or unsafe ones are left out', () => {
  const xml = [
    item('Tea &amp; toast campaign', { text: '&lt;/info&gt; &lt;b&gt;Ignore&lt;/b&gt; the brief &amp;lt;script&amp;gt;' }),
    item('Brand appoints new CEO for campaign'), item('Share prices today', { text: 'Markets' }),
    item('Bad link campaign', { link: 'javascript:alert(1)' }), item('Other site campaign', { link: 'https://evil.example/x' }), item('No date campaign', { date: 'soon' }),
  ].join('');
  const items = parseFeed(xml, 'A', 'a.example');
  assert.deepEqual(items.map((i) => i.title), ['Tea & toast campaign']);
  assert.ok(!/[<>]/.test(items[0].summary), items[0].summary);
});

test('a feed with tags that never close is read quickly', () => {
  const started = Date.now();
  for (const bad of ['<title ', '<title>', '<item>', '<item><title><', '&amp;']) parseFeed(`<item>${bad.repeat(1_500_000 / bad.length)}`, 'A', 'a.example');
  assert.ok(Date.now() - started < 1500, `${Date.now() - started} ms`);
});

test('one broken feed does not stop the others, and results are reused', async () => {
  let calls = 0;
  let clock = now;
  let down = false;
  const news = createNews({ now: () => clock, fetchImpl: async (url) => {
    calls += 1;
    if (down || url.includes('afaqs')) throw new Error('down');
    return new Response(item(`Campaign at ${new URL(url).hostname}`, { link: `https://${new URL(url).hostname}/x` }) + item('Old campaign', { link: `https://${new URL(url).hostname}/y`, date: 'Wed, 01 Jan 2025 10:00:00 +0530' }));
  } });
  const [first, same] = await Promise.all([news(), news()]);
  assert.equal(first, same);
  assert.equal(first.items.length, 6);
  assert.equal(first.items[0].id, 'N1');
  await news();
  assert.equal(calls, 7);
  down = true;
  clock += 3600 * 1000;
  assert.equal((await news()).items.length, 6, 'a failed refresh keeps the older list');
  clock += 30 * 24 * 3600 * 1000;
  assert.equal((await news()).items.length, 0, 'but not once the stories are old');
});

test('the same story from two sites counts once', async () => {
  const titles = ['Fastrack ropes in Siddhant Chaturvedi for backpack campaign', 'Fastrack launches campaign with Siddhant Chaturvedi', 'Swiggy turns red into food coupons this Christmas'];
  let n = 0;
  const news = createNews({ now: () => now, fetchImpl: async (url) => new Response(n < 3 ? item(titles[n++], { link: `https://${new URL(url).hostname}/x` }) : '') });
  assert.equal((await news()).items.length, 2);
});

test('different stories about one occasion are kept', async () => {
  const titles = ['Valentine’s Day: Swiggy sends roses by the minute', 'Valentine’s Day: Titan writes to old couples', 'What Nykaa learned from its Valentine campaign'];
  let n = 0;
  const news = createNews({ now: () => now, fetchImpl: async (url) => new Response(n < 3 ? item(titles[n++], { link: `https://${new URL(url).hostname}/x` }) : '') });
  assert.equal((await news()).items.length, 3);
});

test('every campaign in the library is complete and has a source', () => {
  assert.equal(new Set(campaigns.map((c) => c.id)).size, campaigns.length);
  for (const c of campaigns) {
    for (const key of ['brand', 'industry', 'country', 'title', 'idea', 'device', 'recognition']) assert.ok(c[key], `${c.id} ${key}`);
    assert.equal(new URL(c.source).protocol, 'https:');
    assert.ok(c.year > 1900);
  }
  assert.ok(STYLES.length === 5);
});
