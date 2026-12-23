// Hard limits. Agents cannot override anything here.
import { AUDIENCES, brand, campaigns, competitors } from './config.js';

const NOTES = ['jasmine', 'mogra', 'oud', 'oudh', 'agarwood', 'vetiver', 'khus', 'sandalwood', 'chandan', 'musk', 'vanilla',
  'saffron', 'kesar', 'lime', 'bergamot', 'lavender', 'patchouli', 'petrichor', 'green tea', 'cardamom', 'elaichi', 'tuberose', 'cedar'];
const BLOCKED = [
  [/long[- ]?lasting|\blasts?\s+(all|for|\d|longer)|\ball[- ](day|night)\b|\b\d+\s?(hours?|hrs?)\b/i, 'claims how long the scent lasts'],
  [/\b(cures?|heals?|healing|therapeutic|anxiety|stress[- ]relief|aphrodisiac|pheromones?|hypoallergenic|skin[- ]safe)\b/i, 'makes a health claim'],
  [/\b(award|number one|best[- ]?sell(ing|er)|top[- ]rated|clinically|dermatolog\w*)\b|#1\b|\bno\. ?1\b|\b[\d,]+\+? (customers|reviews|people|orders)\b/i, 'uses an unproven award, review or sales claim'],
  [/\b\d+\s?%|\bdiscount|\bcashback\b|\bfree (shipping|delivery|gift)|\bbuy one\b|\bflat off\b/i, 'mentions an offer that does not exist'],
  [/\b(arrives?|deliver(s|ed|y)?|ships?|shipped|reach(es)?)\b[^.!?]{0,60}\b(in time|by|before|within|overnight|tomorrow|same[- ]day)\b/i, 'promises a delivery date'],
  [/\bhttps?:|\bwww\.|\b[\w-]+\.(com|in|co|net|org|shop|store|example)\b|\b\d{5}[ -]?\d{5}\b/i, 'contains a web address or phone number'],
];
const names = [...new Set([...competitors.flatMap((c) => c.brand.split(' by ')), ...campaigns.flatMap((c) => c.brand.split(' and ')), 'Cadbury', 'Titan', 'Coke'])];
const simple = (text) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim()} `;
const famousLines = campaigns.filter((c) => c.line).map((c) => simple(c.line));

export function checkIdea(idea) {
  const problems = [];
  const product = brand.products.find((p) => p.id === idea.product);
  if (!product) return ['names a product we do not sell'];
  if (!AUDIENCES.includes(idea.audience)) problems.push('has no valid audience');
  const copy = `${idea.headline} ${idea.text}`;
  if (!idea.headline.trim() || !idea.text.trim()) problems.push('has no copy');
  if (idea.headline.length > 70) problems.push('has a headline over 70 characters');
  if (idea.text.length > 260) problems.push('has copy over 260 characters');
  for (const [pattern, why] of BLOCKED) if (pattern.test(copy)) problems.push(why);
  for (const [, amount] of copy.matchAll(/(?:₹|\brs\.?\s?|\binr\s?)\s?([\d,]+)/gi)) {
    if (Number(amount.replaceAll(',', '')) !== product.price) problems.push('shows the wrong price');
  }
  for (const note of NOTES) {
    if (new RegExp(`\\b${note}\\b`, 'i').test(copy) && !product.notes.includes(note)) problems.push(`mentions ${note}, which is not in ${product.name}`);
  }
  for (const name of names) if (new RegExp(`\\b${name}\\b`).test(copy)) problems.push('names another brand');
  if (famousLines.some((line) => simple(copy).includes(line))) problems.push('reuses a famous advertising line');
  const known = new Set([...brand.facts, ...product.facts].map((f) => f.id));
  if (idea.facts.some((f) => !known.has(f))) problems.push('cites a fact that is not in the brand file');
  return [...new Set(problems)];
}

/** Problems with the Lead's choice of ads. earlier: ads from round 1 that may be kept (one at most). */
export function checkPicks(picks, pool, earlier = []) {
  const problems = [];
  if (picks.length !== 4) problems.push('Pick exactly four ads.');
  if (new Set(picks).size !== picks.length) problems.push('Each ad can be picked once.');
  const unknown = picks.filter((id) => !pool.includes(id) && !earlier.includes(id));
  if (unknown.length) problems.push(`Not available: ${unknown.join(', ')}.`);
  if (picks.filter((id) => earlier.includes(id)).length > 1) problems.push('Only one ad from round 1 can be kept.');
  return problems;
}
