// The founder's review of a finished campaign, and what the next campaign is told about it.
import { LIMITS, brand, styleName } from './config.js';
import { times } from './metrics.js';

/** What the founder would do differently with an ad. The key is stored, the text goes to the agents. */
export const CHANGES = {
  caption: 'would change the caption', idea: 'would change the idea', audience: 'would change the audience',
  timing: 'would change the timing', nothing: 'would run it again as it is',
};
const VIEWS = 16;

/** Two lessons make the same claim when they compare the same things, whichever campaign they came from. */
export const claim = (l) => [l.style, l.audience, l.versus, l.direction].join('|');

/** The team's reading of one ad, worked out from its figures. */
export function adReading(ad, target) {
  const { roas, purchases } = ad.metrics;
  const figures = `${times(roas)} from ${purchases} ${purchases === 1 ? 'order' : 'orders'}, against a target of ${times(target)}`;
  const early = purchases < LIMITS.earlyPurchases ? ' Few orders, so this is an early result.' : '';
  if (ad.status === 'stopped') return `Stopped early: ${figures}.${early}`;
  return `${roas >= target ? 'Worked' : 'Fell short'}: ${figures}.${early}`;
}

/** Everything in a finished campaign the founder can judge. Never includes a lesson's check, which agents must not see. */
export function reviewItems(run) {
  const productName = (id) => brand.products.find((p) => p.id === id)?.name ?? id;
  return [
    ...run.lessons.map((l) => ({ target: l.id, kind: 'lesson', title: l.text, detail: `${l.confidence} confidence`, reading: l.evidence, claim: claim(l) })),
    ...run.ads.map((a) => ({
      target: a.id, kind: 'ad', letter: a.letter, title: a.headline, text: a.text, reading: adReading(a, run.brief.targetRoas),
      detail: `${styleName(a.style)}, ages ${a.audience}, ${productName(a.product)}, round ${a.round}`,
    })),
    { target: 'campaign', kind: 'campaign', title: run.brief.occasion },
  ];
}

/** Newest verdict for each claim. reviews: newest first. */
function verdicts(reviews) {
  const latest = new Map();
  for (const r of reviews) if (r.kind === 'lesson' && !latest.has(r.claim)) latest.set(r.claim, r);
  return latest;
}
export const verdictOn = (reviews) => { const latest = verdicts(reviews); return (lesson) => latest.get(claim(lesson)) ?? null; };

/** The founder's views as sentences for the agents. Views with a reason come first, because they teach the most. */
export function founderViews(reviews) {
  const latest = verdicts(reviews);
  const current = reviews.filter((r) => r.kind !== 'lesson' || latest.get(r.claim) === r);
  const said = (r) => (r.reason ? `: "${r.reason}"` : '.');
  const sentence = {
    campaign: (r) => `On the ${r.title} campaign as a whole${said(r)}`,
    lesson: (r) => `Lesson "${r.title}" (${r.reading}) The founder ${r.verdict === 'agree' ? 'agrees' : 'disagrees, so do not act on it'}${said(r)}`,
    ad: (r) => `Ad "${r.title}" (${r.detail}). ${r.reading} The founder ${r.verdict === 'agree' ? 'agrees' : 'disagrees'} with this reading${r.change ? ` and ${CHANGES[r.change]}` : ''}${said(r)}`,
  };
  return [...current].sort((a, b) => Boolean(b.reason) - Boolean(a.reason) || b.at - a.at).slice(0, VIEWS).map((r) => sentence[r.kind](r));
}
