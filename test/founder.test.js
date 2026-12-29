import test from 'node:test';
import assert from 'node:assert/strict';
import { adReading, founderViews, reviewItems, verdictOn } from '../server/founder.js';

const ad = (extra) => ({ status: 'ended', metrics: { roas: 1.2, purchases: 20 }, ...extra });
const lesson = { style: 'rhyme', audience: 'all', versus: 'average', direction: 'worse' };
const view = (extra) => ({ kind: 'lesson', claim: 'rhyme|all|average|worse', title: 'Rhyme did worse', reading: '3 purchases.', verdict: 'disagree', reason: '', at: 1, ...extra });

test('the team’s reading of an ad follows its figures', () => {
  assert.equal(adReading(ad(), 2.5), 'Fell short: 1.2x from 20 orders, against a target of 2.5x.');
  assert.match(adReading(ad({ metrics: { roas: 3, purchases: 1 } }), 2.5), /^Worked: 3\.0x from 1 order, .* early result\.$/);
  assert.match(adReading(ad({ status: 'stopped' }), 2.5), /^Stopped early/);
});

test('the newest verdict on a claim wins, whichever campaign it came from', () => {
  const reviews = [view({ verdict: 'agree', at: 2 }), view()];
  assert.equal(verdictOn(reviews)(lesson).verdict, 'agree');
  assert.equal(verdictOn(reviews)({ ...lesson, direction: 'better' }), null);
  assert.equal(founderViews(reviews).length, 1);
});

test('views with a reason come first, and the list is limited', () => {
  const plain = Array.from({ length: 30 }, (_, i) => ({ kind: 'ad', title: `Ad ${i}`, detail: 'd', reading: 'r.', verdict: 'agree', reason: '', at: 100 + i }));
  const views = founderViews([...plain, view({ reason: 'Festival week' })]);
  assert.equal(views.length, 16);
  assert.match(views[0], /do not act on it: "Festival week"/);
});

test('review items never carry the check against hidden preferences', () => {
  const run = { brief: { occasion: 'Diwali', targetRoas: 2 }, ads: [], lessons: [{ ...lesson, id: 'l', text: 't', evidence: 'e', confidence: 'low', check: 'right' }] };
  assert.ok(!JSON.stringify(reviewItems(run)).includes('right'));
});
