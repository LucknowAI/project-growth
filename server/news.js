// The latest advertising news, read from public feeds when a campaign starts.
const FEEDS = [
  ['ET BrandEquity', 'https://brandequity.economictimes.indiatimes.com/rss/advertising'],
  ['afaqs!', 'https://www.afaqs.com/rss'],
  ['BestMediaInfo', 'https://bestmediainfo.com/rss'],
  ['MediaNews4U', 'https://www.medianews4u.com/feed/'],
  ['Social Samosa', 'https://www.socialsamosa.com/rss'],
  ['Famous Campaigns', 'https://www.famouscampaigns.com/feed/'],
  ['Marketing Dive', 'https://www.marketingdive.com/feeds/news/'],
];
const WANTED = /\b(campaigns?|ad films?|brand films?|tvc|billboards?|trends?|nostalgi[ac]|festive|perfumes?|fragrances?|gen z|valentine\w*|christmas|weddings?)\b/i;
const STAFF_AND_FINANCE = /\b(appoints?|appointed|joins|elevates?|steps down|resigns?|ceo|cmo|cbo|chief \w+ officer|court|cci|lawsuit|ratings|ipo|revenue|crore|acquires?|mandate|news headlines|ad bookings|advertising costs)\b/i;
const DAY = 24 * 3600 * 1000;
const MAX_BYTES = 1_500_000;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '-', mdash: '-', hellip: '…' };
const decode = (text) => text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w{2,8}));/gi, (all, hex, dec, name) => {
  const code = hex ? Number.parseInt(hex, 16) : Number(dec);
  if (name) return ENTITIES[name.toLowerCase()] ?? all;
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});
/** Plain text with no tags or angle brackets, so feed text can never close the block that holds it in a prompt. */
const plain = (text, max) => decode(decode(text.replace(/<!\[CDATA\[|\]\]>/g, ''))).replace(/<[^>]*>/g, ' ').replace(/[<>]/g, ' ').replace(/[\s\u200b\ufeff]+/g, ' ').trim().slice(0, max).toWellFormed();

/** Stops reading once a feed is larger than it should be. */
async function readBody(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > MAX_BYTES) break;
  }
  return Buffer.concat(chunks).toString('utf8');
}

const COMMON = new Set('campaign campaigns launches launched launch brand brands film films with this that from into their christmas festive india indian valentine valentines wedding diwali what when where inside best brings back more'.split(' '));
const keyWords = (title) => [...new Set(title.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])].filter((w) => !COMMON.has(w));
/** Several sites report the same campaign. Counted twice, it would look like a trend. */
function sameStory(a, b) {
  const [x, y] = [keyWords(a), keyWords(b)];
  const shared = x.filter((w) => y.includes(w)).length;
  return a === b || shared >= 3 || Boolean(x[0] && x[0] === y[0]); // a headline usually opens with the brand
}

/** The text of the first such tag. Plain searches, because a pattern can take many seconds on a broken feed. */
function inside(item, tag) {
  const open = item.search(new RegExp(`<${tag}[\\s>]`));
  const start = open < 0 ? -1 : item.indexOf('>', open);
  const end = start < 0 ? -1 : item.indexOf(`</${tag}>`, start);
  return end < 0 ? '' : item.slice(start + 1, end);
}

export function parseFeed(xml, source, host) {
  const items = [];
  for (const part of xml.split(/<item[\s>]/).slice(1, 200)) {
    const item = part.split('</item>')[0].slice(0, 60_000);
    const get = (tag, max) => plain(inside(item, tag).slice(0, 4000), max);
    const title = get('title', 160);
    const link = get('link', 400);
    const at = Date.parse(get('pubDate', 60));
    if (!title || !at || !URL.canParse(link)) continue;
    const url = new URL(link);
    if (url.protocol !== 'https:' || url.hostname !== host) continue;
    const summary = get('description', 220);
    if (!WANTED.test(`${title} ${summary}`) || STAFF_AND_FINANCE.test(title)) continue;
    items.push({ title, summary, url: url.href, source, at });
  }
  return items;
}

/** Returns a function that gives the latest items. Results are kept for 30 minutes and shared by everyone. */
export function createNews({ fetchImpl = fetch, now = Date.now, keepMs = 30 * 60000 } = {}) {
  let saved = null;
  let loading = null;
  const read = async ([source, address]) => {
    const response = await fetchImpl(address, { redirect: 'error', signal: AbortSignal.timeout(6000), headers: { accept: 'application/rss+xml, application/xml, text/xml' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const items = parseFeed(await readBody(response), source, new URL(address).hostname);
    if (!items.length) console.warn(`[news] ${source}: nothing usable in the feed`);
    return items.slice(0, 8);
  };
  const load = async () => {
    const results = await Promise.allSettled(FEEDS.map(read));
    results.forEach((r, i) => { if (r.status === 'rejected') console.warn(`[news] ${FEEDS[i][0]}: ${r.reason.message}`); });
    const recent = (i) => i.at > now() - 21 * DAY && i.at < now() + DAY;
    const items = results.flatMap((r) => r.value ?? []).filter(recent)
      .sort((a, b) => b.at - a.at).filter((item, n, all) => !all.slice(0, n).some((earlier) => sameStory(earlier.title, item.title))).slice(0, 48).map((item, n) => ({ id: `N${n + 1}`, ...item }));
    // A failed refresh keeps the older list. Its date shows how old it is.
    if (items.length) saved = { checkedAt: now(), items };
    return saved ? { ...saved, items: saved.items.filter(recent) } : { checkedAt: null, items: [] };
  };
  return async () => {
    if (saved && now() - saved.checkedAt < keepMs) return saved;
    loading ??= load().finally(() => { loading = null; });
    return loading;
  };
}
