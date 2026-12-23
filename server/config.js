import fs from 'node:fs';

const read = (name) => JSON.parse(fs.readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8'));
export const brand = read('brand.json');
export const competitors = read('competitors.json');

export const AUDIENCES = ['18-24', '25-34', '35-44', '45+'];
export const STYLES = [
  { id: 'contradiction', name: 'Contradiction', how: 'Say the opposite of what everyone else says on this occasion.' },
  { id: 'rhyme', name: 'Rhyme', how: 'A short line with rhyme or rhythm that people repeat. Simple Hindi-English mixes are fine.' },
  { id: 'nostalgia', name: 'Nostalgia', how: 'A specific shared Indian memory: a school corridor, a landline call, the first rain.' },
  { id: 'humour', name: 'Humour', how: 'A dry, observed joke about how people really behave. No puns on scent.' },
  { id: 'pride', name: 'Indian pride', how: 'Indian fragrance as an equal of French perfume, without lecturing.' },
  { id: 'ritual', name: 'Everyday ritual', how: 'A small daily moment the perfume belongs to, rather than a grand occasion.' },
  { id: 'gifting', name: 'Gifting', how: 'The person who has to choose a gift, and what the gift says about them.' },
];
export const styleName = (id) => STYLES.find((s) => s.id === id)?.name ?? id;

// Model, temperature and reasoning effort for each role. Change a role here.
const GLM = 'zai-org/GLM-5.3';
const KIMI = 'moonshotai/Kimi-K3.1-Pro';
const DEEPSEEK = 'deepseek-ai/DeepSeek-V4.1-Flash-1214';
export const MODELS = {
  lead: { model: 'Qwen/Qwen4-Max', backup: GLM, temperature: 0.3, effort: 'low' },
  researcher: { model: DEEPSEEK, backup: 'tencent/Hy4', temperature: 0.3, effort: 'low' },
  analyst: { model: DEEPSEEK, backup: 'Qwen/Qwen4-Max', temperature: 0.2, effort: 'low' },
  critic: { model: DEEPSEEK, backup: 'Qwen/Qwen4-Max', temperature: 0.4, effort: 'low' },
  panel: { model: 'tencent/Hy4', backup: DEEPSEEK, temperature: 0.8, effort: 'none' },
  creativeA: { model: GLM, backup: KIMI, temperature: 0.9, effort: 'low' },
  creativeB: { model: KIMI, backup: GLM, temperature: 0.9, effort: 'low' },
  wording: { model: 'MiniMaxAI/MiniMax-M3', backup: 'google/gemma-4-31B-it-turbo', temperature: 0, effort: 'none' },
};
export const IMAGE_MODELS = ['google/nano-banana-2-lite', 'black-forest-labs/FLUX-2-klein-9b'];

export const CREATIVES = STYLES.map((style, i) => ({ id: `creative-${i + 1}`, style, role: i < 4 ? 'creativeA' : 'creativeB' }));

export const PERSONAS = [
  { name: 'Ananya', age: '18-24', about: '21, final-year student in Pune. Lives on Instagram, splits bills, buys small things for herself.' },
  { name: 'Rohit', age: '25-34', about: '29, product analyst in Bengaluru. Married last year. Compares prices, dislikes being sold to.' },
  { name: 'Farah', age: '35-44', about: '39, runs a clinic in Lucknow. Two children, little free time, pays for quality.' },
  { name: 'Suresh', age: '45+', about: '52, bank manager in Nagpur. Grew up with attar at home. Buys gifts for his wife and daughter.' },
];

export const MARKETS = [
  { id: 'market-1', name: 'Market 1', seed: 4101 },
  { id: 'market-2', name: 'Market 2', seed: 4202 },
  { id: 'market-3', name: 'Market 3', seed: 4303 },
];

export const LIMITS = { runsPerDay: 20, maxAdShare: 0.5, minSpendToStop: 2000, earlyPurchases: 8, leadQuestions: 4, runCost: 2, userMessages: 30 };
