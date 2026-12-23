// Every number the agents or the screen see is calculated here. Undefined ratios are null, never 0.
const ratio = (a, b) => (b > 0 ? a / b : null);

export function summarise(days) {
  const t = { spend: 0, impressions: 0, clicks: 0, purchases: 0, value: 0 };
  for (const d of days) for (const k in t) t[k] += d[k];
  return {
    ...t,
    roas: ratio(t.value, t.spend),
    cac: ratio(t.spend, t.purchases),
    ctr: ratio(t.clicks, t.impressions),
    cpc: ratio(t.spend, t.clicks),
  };
}

export const rupees = (n) => (n == null ? '-' : `₹${Math.round(n).toLocaleString('en-IN')}`);
export const times = (n) => (n == null ? '-' : `${n.toFixed(1)}x`);
export const percent = (n, d = 1) => (n == null ? '-' : `${(n * 100).toFixed(d)}%`);
