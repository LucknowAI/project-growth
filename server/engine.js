import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { AD_IMAGES, AUDIENCES, CREATIVES, LIMITS, MARKETS, PERSONAS, STYLES, brand, campaigns, competitors, styleName } from './config.js';
import * as ask from './prompts.js';
import { founderViews, verdictOn } from './founder.js';
import { checkIdea, checkPicks } from './rules.js';
import { rupees, summarise, times } from './metrics.js';
import { budgetRule, chanceBest, checkLesson, compareWithRandom, createMarket, frequency, hash, pastAds, simulateDay, splitBudget } from './simulator.js';

export const STEPS = ['Research', 'Ideas', 'Review', 'Decide', 'Live', 'Learn'];
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const clip = (text, max) => { const t = String(text ?? '').trim(); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };
class Stopped extends Error {}
class OverLimit extends Error {}

export class Run {
  constructor({ id = randomUUID(), brief, llm, store, lessons = [], reviews = [], news = async () => ({ items: [] }), dayMs = 1300, questionMs = 60000, kickoffMs = 30 * 60000, seed = hash(randomUUID()) }) {
    Object.assign(this, { id, brief, llm, store, news, dayMs, questionMs, kickoffMs, seed });
    this.research = { references: [], trends: [] };
    this.marketSeed = MARKETS.find((m) => m.id === brief.market).seed;
    this.market = createMarket(this.marketSeed); // never passed to a prompt
    this.past = pastAds(this.marketSeed);
    // Passed to prompts directly, not through memory, which drops old entries in a long campaign.
    this.views = founderViews(reviews);
    const verdict = verdictOn(reviews);
    this.rejected = (lesson) => verdict(lesson)?.verdict === 'disagree';
    this.lessons = lessons.filter((l) => !this.rejected(l));
    this.newLessons = [];
    this.memory = [];
    this.events = [];
    this.images = [];
    this.costs = {};
    this.rounds = [];
    this.startedAt = Date.now();
    this.paused = false;
    this.stopped = false;
    this.cancel = new AbortController();
    this.aborted = new Promise((_, reject) => { this.cancel.signal.addEventListener('abort', () => reject(new Stopped())); });
    this.aborted.catch(() => {}); // only ever raced against
    this.view = {
      status: 'running', step: 'Research', round: 1, day: 0,
      team: Object.fromEntries(['lead', 'researcher', 'analyst', ...CREATIVES.map((c) => c.id), 'critic', 'panel'].map((a) => [a, { status: 'idle', task: '' }])),
      ads: [], totals: summarise([]), series: [], question: null, lessons: [], result: null, error: null, cost: 0,
    };
  }

  // --- State, events and control -------------------------------------------------------------

  snapshot() {
    return { id: this.id, brief: this.brief, startedAt: this.startedAt, endedAt: this.endedAt ?? null, ...this.view };
  }

  save() {
    this.store.saveRun({ ...this.snapshot(), seed: this.seed });
  }

  event(type, agent, text, extra = {}) {
    const event = { seq: this.events.length + 1, at: Date.now(), type, agent, text: clip(text, 700), round: this.view.round, step: this.view.step, ...structuredClone(extra) };
    this.events.push(event);
    this.store.addEvent(this.id, event);
    if (['message', 'question', 'user', 'decision', 'budget'].includes(type) && !extra.quiet) {
      this.memory.push(`${agent}${extra.to ? ` to ${extra.to}` : ''}: ${event.text}`);
    }
    return event;
  }

  /** Adds up AI cost in dollars, by role, so expensive parts are easy to spot. */
  spend(role, dollars) {
    this.view.cost += dollars;
    this.costs[role] = (this.costs[role] ?? 0) + dollars;
  }

  step(name) {
    this.view.step = name;
    this.event('step', 'system', name);
    this.save();
  }

  async gate() {
    while (this.paused && !this.stopped) await wait(150);
    if (this.stopped) throw new Stopped();
  }

  pause() {
    if (this.view.status !== 'running') return;
    this.paused = true;
    this.pausedAt = Date.now();
    this.view.status = 'paused';
    this.save();
  }

  resume() {
    if (this.view.status !== 'paused') return;
    this.paused = false;
    if (this.view.question?.deadline) this.view.question.deadline += Date.now() - this.pausedAt;
    this.expiresAt += Date.now() - this.pausedAt;
    this.view.error = null;
    this.view.status = 'running';
    this.save();
  }

  /** reason 'interrupted' is used when the app itself is shutting down. */
  stop(reason = 'stopped') {
    this.stopped = true;
    this.endStatus = reason;
    this.cancel.abort(); // also cancels model calls that are still being answered
    this.answerQuestion?.(null);
  }

  /** Runs one agent and keeps its status on the team list. */
  async agent(id, role, task, request) {
    await this.gate();
    if (this.view.cost > LIMITS.runCost) throw new OverLimit();
    this.busy ??= {};
    this.busy[id] = (this.busy[id] ?? 0) + 1;
    this.view.team[id] = { status: 'working', task };
    try {
      const { data, cost, model } = await Promise.race([this.llm.chat(role, { ...request, signal: this.cancel.signal }), this.aborted]);
      this.spend(role, cost);
      this.busy[id] -= 1;
      this.view.team[id] = { status: this.busy[id] ? 'working' : 'done', task, model };
      return data;
    } catch (error) {
      this.spend(role, error.cost ?? 0);
      this.busy[id] -= 1;
      this.view.team[id] = { status: 'failed', task };
      throw error;
    } finally {
      if (this.stopped) throw new Stopped();
    }
  }

  /** Pauses the run, shows why, and waits for the user to resume. */
  async hold(error) {
    this.pause();
    this.view.error = error;
    this.save();
    await this.gate();
  }

  /** For agents the run cannot continue without: pause, show the error, try again on resume. */
  async must(id, role, task, request) {
    for (;;) {
      const data = await this.maybe(id, role, task, request);
      if (data) return data;
      await this.hold(`${id === 'lead' ? 'The Lead' : 'The Analyst'} could not be reached. Resume to try again.`);
    }
  }

  /** For agents the run can do without. Returns null when one does not respond. */
  async maybe(id, role, task, request) {
    for (;;) {
      try {
        return await this.agent(id, role, task, request);
      } catch (error) {
        if (error instanceof Stopped || error instanceof OverLimit) throw error;
        console.error(`[run ${this.id}] ${id}: ${error.message}`);
        // Without credit every agent fails, so wait for a fix instead of carrying on without them.
        if (!error.account) return null;
        await this.hold(error.account);
      }
    }
  }

  // --- The user --------------------------------------------------------------------------------

  /** Shows questions and waits. Resolves to the answers, or null when time runs out. */
  async askUser(items, timeoutMs, showTimer) {
    this.view.question = { id: randomUUID(), items, deadline: showTimer ? Date.now() + timeoutMs : null };
    this.save();
    let timer;
    const reply = await new Promise((resolve) => {
      this.answerQuestion = resolve;
      // The clock stands still while the run is paused.
      this.expiresAt = Date.now() + timeoutMs;
      timer = setInterval(() => { if (!this.paused && Date.now() >= this.expiresAt) resolve(undefined); }, Math.min(250, timeoutMs));
    });
    clearInterval(timer);
    this.answerQuestion = null;
    this.view.question = null;
    this.save();
    if (this.stopped) throw new Stopped();
    return reply;
  }

  /** Information from the user: answers to an open question, or anything they want to add. */
  receive({ questionId, answers, text }) {
    const open = this.view.question;
    if (answers && open && questionId === open.id) {
      const given = open.items.map((q, i) => ({ q: q.text, a: clip(answers[i], 400) })).filter((x) => x.a);
      if (given.length) this.event('user', 'user', given.map((x) => `${x.q} ${x.a}`).join('\n'), { answers: given });
      this.answerQuestion?.(given);
      return true;
    }
    if (!text?.trim() || this.events.filter((e) => e.type === 'user').length >= LIMITS.userMessages) return false;
    this.event('user', 'user', clip(text, 600));
    return true;
  }

  // --- The campaign ----------------------------------------------------------------------------

  async start() {
    try {
      this.save();
      await this.opening();
      await this.round(1);
      await this.round(2);
      await Promise.race([Promise.all(this.images), this.aborted]);
      await this.gate();
      this.finish();
    } catch (error) {
      if (error instanceof Stopped) {
        this.view.status = this.endStatus;
        this.event('system', 'system', this.endStatus === 'stopped' ? 'Campaign stopped.' : 'The app restarted before this campaign finished.');
      } else {
        console.error(`[run ${this.id}]`, error);
        this.view.status = 'failed';
        this.view.error = error instanceof OverLimit ? 'This campaign reached its AI cost limit and was ended.' : 'The campaign ended because of an unexpected error.';
        this.cancel.abort();
      }
    }
    for (const member of Object.values(this.view.team)) if (member.status === 'working') member.status = 'idle';
    this.view.question = null;
    this.endedAt = Date.now();
    const parts = Object.entries(this.costs).sort((a, b) => b[1] - a[1]).map(([role, dollars]) => `${role} ${dollars.toFixed(3)}`);
    console.log(`[run ${this.id}] ${this.view.status}, AI cost $${this.view.cost.toFixed(3)}: ${parts.join(', ')}`);
    this.save();
    await this.store.flush();
  }

  async opening() {
    this.step('Research');
    if (this.views.length) this.event('system', 'system', 'The team has your views from earlier campaigns.', { data: { views: this.views } });
    const market = this.studyMarket();
    const history = this.must('analyst', 'analyst', 'Reading past ads', ask.analyse({ title: 'Past ads, 14 days each', rows: this.past })).then((found) => {
      this.event('message', 'analyst', found.message, { to: 'lead', data: { findings: found.findings.slice(0, 6), rows: this.past } });
      this.memory.push(`Past ads:\n${ask.resultsText(this.past)}`);
    });
    const questions = (async () => {
      const first = await this.must('lead', 'lead', 'Preparing questions', ask.kickoff({ brief: this.brief, lessons: this.lessons, views: this.views }));
      if (this.lessons.length) this.memory.push(`Lessons from earlier campaigns:\n${ask.lessonsText(this.lessons)}`);
      const items = first.questions.slice(0, 3).map((q) => ({ text: clip(q.text, 180), options: q.options.slice(0, 3).map((o) => clip(o, 60)) }));
      if (!items.length) return this.event('message', 'lead', first.message, { to: 'team' });
      this.event('question', 'lead', first.message, { to: 'user', data: { questions: items } });
      this.view.team.lead = { status: 'waiting', task: 'Waiting for your answers' };
      const answers = await this.askUser(items, this.kickoffMs, false);
      if (answers === undefined) { this.stop(); throw new Stopped(); }
      if (!answers?.length) this.event('system', 'system', 'No answers given. The Lead will work from the brief.');
      this.view.team.lead = { status: 'done', task: 'Read your answers' };
      return null;
    })();
    await Promise.all([market, history, questions]);
  }

  /** Competitors, famous campaigns from any industry, and what brands are doing this week. */
  async studyMarket() {
    this.view.team.researcher = { status: 'working', task: 'Reading today’s advertising news' };
    const { items } = await Promise.race([this.news(), this.aborted]).catch((error) => {
      if (this.stopped) throw new Stopped();
      console.error(`[run ${this.id}] news: ${error.message}`);
      return { items: [] };
    });
    if (!items.length) this.event('system', 'system', 'Today’s advertising news could not be loaded. The Researcher is using saved campaigns only.');
    const found = await this.maybe('researcher', 'researcher', 'Comparing campaigns and trends', ask.research({ brief: this.brief, news: items }));
    if (!found) return this.event('system', 'system', 'The Researcher did not respond. Continuing without market research.');
    // Only sources that were in the lists count, so an invented one never reaches the team or the screen.
    const references = found.references.flatMap((r) => {
      const c = campaigns.find((x) => x.id === r.source.trim());
      return c ? [{ id: c.id, brand: c.brand, title: c.title, year: c.year, url: c.source, idea: clip(r.idea, 240), style: r.style }] : [];
    }).filter((r, i, all) => all.findIndex((x) => x.id === r.id) === i).slice(0, 5);
    const trends = found.trends.map((t) => ({
      trend: clip(t.trend, 160), use: clip(t.use, 240),
      links: [...new Set(t.sources.map((s) => s.trim()))].flatMap((s) => items.filter((i) => i.id === s)).slice(0, 4).map(({ title, url, source }) => ({ title, url, source })),
    })).filter((t) => t.links.length > 1).slice(0, 3);
    this.research = { references, trends };
    this.event('message', 'researcher', found.message, { to: 'lead', data: { gaps: found.gaps.slice(0, 5), crowded: found.crowded.slice(0, 5), trends, references } });
    this.memory.push(`researcher detail: crowded: ${found.crowded.join('; ')}\ngaps: ${found.gaps.map((g) => g.gap).join('; ')}${trends.length ? `\ncurrent trends: ${trends.map((t) => `${t.trend} (${t.use})`).join('; ')}` : ''}${references.length ? `\ninsights to borrow: ${references.map((r) => `${styleName(r.style)}: ${r.idea}`).join('; ')}` : ''}`);
    return null;
  }

  async round(n) {
    const { view } = this;
    view.round = n;
    view.day = 0;
    if (n > 1) {
      this.step('Research');
      const rows = this.adRows(1);
      const found = await this.must('analyst', 'analyst', 'Reviewing round 1', ask.analyse({ title: 'Round 1 results', rows }));
      this.event('message', 'analyst', found.message, { to: 'lead', data: { findings: found.findings.slice(0, 6), rows } });
      this.memory.push(`Round 1 results:\n${ask.resultsText(rows)}`);
    }
    const ideas = await this.createIdeas(n);
    const reviewed = await this.review(ideas);
    const picks = await this.decide(n, ideas, reviewed);
    await this.live(n, picks);
    await this.learn(n);
  }

  async createIdeas(n) {
    this.step('Ideas');
    const plan = await this.must('lead', 'lead', 'Writing the brief', ask.writeBrief({ brief: this.brief, memory: this.memoryText(), round: n, creatives: CREATIVES, rows: this.allRows(), views: this.views }));
    this.event('message', 'lead', plan.message, { to: 'creatives', data: { brief: clip(plan.brief, 1500), notes: plan.notes.slice(0, 7) } });
    const used = this.rounds.flatMap((r) => r.pool.map((i) => i.headline));
    let count = 0;
    let replies = 0;
    const pool = [];
    await Promise.all(CREATIVES.map(async (creative) => {
      const request = ask.create({
        creative, brief: this.brief, leadBrief: plan.brief, lessons: this.lessons, avoid: used, views: this.views,
        borrow: this.research.references.filter((r) => r.style === creative.style.id).map((r) => r.idea), trends: this.research.trends.map((t) => `${t.trend}. ${t.use}`),
        note: plan.notes.find((x) => x.creative === creative.id)?.note,
      });
      const reply = await this.maybe(creative.id, creative.role, 'Writing two ideas', request);
      if (!reply) return this.event('system', creative.id, `${creative.style.name} did not respond and sits out this round.`);
      replies += 1;
      const ideas = reply.ideas.slice(0, 2).map((raw) => {
        count += 1;
        const idea = {
          id: `R${n}-${String(count).padStart(2, '0')}`, style: creative.style.id, creative: creative.id, headline: raw.headline.trim(), text: raw.text.trim(),
          product: this.brief.product === 'all' ? raw.product : this.brief.product, audience: raw.audience, feeling: clip(raw.feeling, 160),
          scene: clip(raw.scene, 400), facts: raw.facts.slice(0, 8),
        };
        // A focus product overrides the Creative's choice, so its facts must be checked against that product.
        idea.problems = raw.product !== idea.product ? ['is for a different product'] : checkIdea(idea);
        return idea;
      });
      pool.push(...ideas.filter((i) => !i.problems.length));
      this.event('ideas', creative.id, reply.message, { to: 'lead', data: { ideas } });
      return null;
    }));
    if (replies < 3 || pool.length < 4) {
      await this.hold('Too few usable ideas came back. Resume to ask the Creatives again.');
      return this.createIdeas(n);
    }
    pool.sort((a, b) => a.id.localeCompare(b.id));
    return pool;
  }

  async review(ideas) {
    this.step('Review');
    const from = this.events.findLastIndex((e) => e.type === 'step' && e.text === 'Ideas');
    const removed = this.events.slice(from).filter((e) => e.type === 'ideas').flatMap((e) => e.data.ideas).filter((i) => i.problems.length);
    if (removed.length) {
      this.event('rule', 'system', `${removed.length} ${removed.length === 1 ? 'idea' : 'ideas'} removed for breaking a rule.`, { data: { removed: removed.map((i) => ({ id: i.id, headline: i.headline, problems: i.problems })) } });
    }
    const reviews = Object.fromEntries(ideas.map((i) => [i.id, { scores: [], objections: [] }]));
    const panel = PERSONAS.map(async (persona) => {
      const reply = await this.maybe('panel', 'panel', 'Reacting to ideas', ask.react({ persona, ideas }));
      if (!reply) return;
      const scores = reply.scores.filter((s) => reviews[s.id]).map((s) => ({ id: s.id, score: Math.max(1, Math.min(10, Math.round(s.score))), reason: clip(s.reason, 120) }));
      for (const s of scores) reviews[s.id].scores.push({ persona: persona.name, age: persona.age, ...s });
      this.event('message', 'panel', reply.message, { to: 'lead', persona: `${persona.name}, ${persona.age}`, data: { scores } });
    });
    const critic = (async () => {
      const reply = await this.maybe('critic', 'critic', 'Looking for problems', ask.criticise({ ideas, brief: this.brief }));
      if (!reply) return this.event('system', 'system', 'The Critic did not respond. The Lead decides without it.');
      const objections = reply.objections.filter((o) => reviews[o.idea]).slice(0, 6).map((o) => ({ ...o, problem: clip(o.problem, 300) }));
      for (const o of objections) reviews[o.idea].objections.push(o);
      return this.event('message', 'critic', reply.message, { to: 'lead', data: { objections } });
    })();
    // Used by the simulator only. It must not appear in events, memory or the view.
    const wording = this.llm.chat('wording', { ...ask.scoreWording({ ideas }), signal: this.cancel.signal }).then(({ data, cost }) => {
      this.spend('wording', cost);
      for (const s of data.scores) { const idea = ideas.find((i) => i.id === s.id); if (idea) idea.wording = Math.max(1, Math.min(10, s.score)); }
    }).catch((error) => console.error(`[run ${this.id}] wording: ${error.message}`));
    await Promise.race([Promise.all([...panel, critic, wording]), this.aborted]);
    return reviews;
  }

  async decide(n, ideas, reviews) {
    this.step('Decide');
    const earlier = n > 1 ? this.adRows(1) : [];
    const pool = ideas.map((i) => i.id);
    const reviewText = (i) => {
      const { scores, objections } = reviews[i.id];
      return `Sales record: ${ask.evidence(this.allRows(), i.style, i.audience)}. Panel: ${scores.map((s) => `${s.age} gave ${s.score}`).join(', ') || 'no scores'}. Critic: ${objections.map((o) => `${o.severity}, ${o.problem}`).join(' / ') || 'nothing raised'}`;
    };
    let asks = LIMITS.leadQuestions;
    let askedUser = false;
    const choose = async (task, final) => {
      let fix;
      let invalid = 0;
      for (;;) {
        const reply = await this.must('lead', 'lead', task, ask.decide({
          brief: this.brief, memory: this.memoryText(), ideas, reviews: reviewText, round: n, earlier, fix, views: this.views,
          asksLeft: final ? 0 : asks, canAskUser: !askedUser,
        }));
        if (reply.action === 'ask_agent' && asks > 0) {
          asks -= 1;
          await this.consult(reply, ideas, reviews, earlier);
          continue;
        }
        if (reply.action === 'ask_user' && asks > 0 && !askedUser) {
          asks -= 1;
          askedUser = true;
          this.event('question', 'lead', reply.question || reply.message, { to: 'user' });
          this.view.team.lead = { status: 'waiting', task: 'Waiting for your answer' };
          const given = await this.askUser([{ text: clip(reply.question || reply.message, 240), options: [] }], this.questionMs, true);
          if (!given?.length) this.event('system', 'system', 'No answer in time. The Lead continues and will state its assumption.');
          if (!given?.length) this.memory.push('user did not answer. State the assumption you make.');
          continue;
        }
        const picks = reply.picks.map((p) => ({ ...p, id: p.id.trim() }));
        const problems = checkPicks(picks.map((p) => p.id), pool, earlier.map((e) => e.id));
        if (!problems.length) return { ...reply, picks };
        invalid += 1;
        fix = problems.join(' ');
        if (invalid > 1) return { ...reply, picks: this.repair(picks, ideas, reviews, earlier), repaired: true };
      }
    };
    const withIdeas = (picks) => picks.map((p) => ({ ...p, idea: ideas.find((i) => i.id === p.id) ?? this.view.ads.find((a) => a.id === p.id) }));

    const first = await choose('Choosing four ads', false);
    this.event('decision', 'lead', first.message, { to: 'critic', data: { picks: this.pickData(withIdeas(first.picks)), replies: first.replies.slice(0, 8), draft: true } });
    const doubts = await this.maybe('critic', 'critic', 'Testing the plan', ask.reviewPlan({ picks: withIdeas(first.picks), brief: this.brief }));
    let final = first;
    if (doubts) {
      this.event('message', 'critic', doubts.message, { to: 'lead', data: { doubts: doubts.objections.slice(0, 3) } });
      this.memory.push(`Your draft choice was ${first.picks.map((p) => p.id).join(', ')}. The Critic doubts: ${doubts.objections.join(' / ')}. Answer each doubt in "replies", then confirm or change your picks.`);
      final = await choose('Making the final choice', true);
    }
    const picks = withIdeas(final.picks);
    this.event('decision', 'lead', final.message, { to: 'team', data: { picks: this.pickData(picks), replies: final.replies.slice(0, 8), draft: false } });
    if (final.repaired) this.event('rule', 'system', 'The Lead’s choice broke a rule twice. Gaps were filled with the Panel’s highest-rated ideas.');
    this.rounds[n - 1] = { pool: ideas, picked: picks.map((p) => this.simAd(p.idea)), budget: this.roundBudget(n) };
    return picks;
  }

  /** The Lead asks one agent. The agent sees only what its role is allowed to see. */
  async consult({ to, question, message }, ideas, reviews, earlier) {
    const text = clip(question || message, 400);
    const target = this.view.team[to] && to !== 'lead' ? to : 'analyst';
    this.event('message', 'lead', text, { to: target });
    const own = target.startsWith('creative') ? ideas.filter((i) => i.creative === target) : ideas;
    const context = {
      researcher: () => [...competitors.map((c) => `${c.brand}: "${c.line}". ${c.idea}`), ...this.research.references.map((r) => `Insight from ${r.brand}, "${r.title}": ${r.idea}`), ...this.research.trends.map((t) => `Current trend: ${t.trend}. ${t.use}`)].join('\n'),
      analyst: () => `Past ads:\n${ask.resultsText(this.past)}${earlier.length ? `\nRound 1:\n${ask.resultsText(earlier)}` : ''}\nIdeas:\n${ideas.map(ask.ideaText).join('\n')}`,
    }[target] ?? (() => `${ask.brandText()}\nIdeas:\n${own.map((i) => `${ask.ideaText(i)}${target === 'panel' ? ` Scores: ${reviews[i.id].scores.map((s) => `${s.age}: ${s.score}, ${s.reason}`).join('; ')}` : ''}`).join('\n')}`);
    const role = CREATIVES.find((c) => c.id === target)?.role ?? target;
    const reply = await this.maybe(target, role, 'Answering the Lead', ask.answer({ agent: target, question: text, context: context() }));
    if (reply) this.event('message', target, reply.message, { to: 'lead' });
    else this.event('system', 'system', 'No answer came back. The Lead continues without it.');
  }

  repair(picks, ideas, reviews, earlier) {
    const kept = [];
    for (const p of picks) {
      const old = earlier.some((e) => e.id === p.id);
      const known = old || ideas.some((i) => i.id === p.id);
      if (known && !kept.some((k) => k.id === p.id) && !(old && kept.some((k) => earlier.some((e) => e.id === k.id))) && kept.length < 4) kept.push(p);
    }
    const rating = (i) => reviews[i.id].scores.reduce((t, s) => t + s.score, 0);
    for (const i of [...ideas].sort((a, b) => rating(b) - rating(a))) {
      if (kept.length < 4 && !kept.some((k) => k.id === i.id)) kept.push({ id: i.id, reason: 'Highest Panel score among the ideas left' });
    }
    return kept;
  }

  async live(n, picks) {
    const { view } = this;
    const letters = 'ABCDEFGH';
    const offset = view.ads.length;
    const ads = picks.map(({ id, reason, idea }, i) => {
      const kept = view.ads.find((a) => a.id === id);
      return {
        id: kept ? `${id}-kept` : id, letter: letters[offset + i], round: n, keptFrom: kept?.letter ?? null, ideaId: id, reason: clip(reason, 300),
        style: idea.style, creative: idea.creative, headline: idea.headline, text: idea.text, product: idea.product, audience: idea.audience, scene: idea.scene,
        image: kept ? kept.image : AD_IMAGES ? 'pending' : 'none', imageOf: kept?.imageOf ?? id, status: 'live', share: 1 / picks.length, chance: null, days: [], seen: kept?.seen ?? 0,
        metrics: summarise([]), frequency: null,
      };
    });
    view.ads.push(...ads);
    this.save();
    if (AD_IMAGES) for (const ad of ads) if (!ad.keptFrom) this.images.push(this.makeImage(ad));

    this.step('Live');
    const budget = this.roundBudget(n);
    const daily = splitBudget(budget, Array(7).fill(1 / 7));
    daily[6] += budget - daily.reduce((a, b) => a + b, 0);
    let shares = ads.map(() => 1 / ads.length);
    for (let day = 1; day <= 7; day += 1) {
      await wait(this.dayMs);
      await this.gate();
      const spend = splitBudget(daily[day - 1], shares);
      ads.forEach((ad, i) => {
        if (!spend[i]) return;
        const result = simulateDay({ market: this.market, ad: this.simAd(ad), spend: spend[i], seenBefore: ad.seen, seed: this.seed, day: (n - 1) * 7 + day });
        ad.days.push(result);
        ad.seen += result.impressions;
        ad.metrics = summarise(ad.days);
        ad.frequency = frequency(ad.seen);
      });
      const chances = chanceBest(ads.map((a) => ({ ...a, stopped: a.status === 'stopped' })));
      ads.forEach((ad, i) => { ad.chance = ad.status === 'stopped' ? null : chances[i]; });
      view.day = day;
      view.totals = summarise(view.ads.flatMap((a) => a.days));
      view.series.push({ day: (n - 1) * 7 + day, roas: view.totals.roas, daily: summarise(ads.flatMap((a) => a.days.filter((d) => d.day === (n - 1) * 7 + day))).roas });
      this.save();
      if (day === 2 || day === 4) shares = await this.moveBudget(day, ads, shares);
    }
    for (const ad of ads) if (ad.status === 'live') ad.status = 'ended';
    for (const ad of ads) this.store.saveAd(this.id, ad);
    this.save();
  }

  async moveBudget(day, ads, before) {
    const next = budgetRule(ads.map((a) => ({ days: a.days, stopped: a.status === 'stopped' })), day);
    const moves = ads.map((ad, i) => ({ ad: ad.letter, from: before[i], to: next.shares[i], stopped: next.stopped[i] && ad.status !== 'stopped', roas: ad.metrics.roas, purchases: ad.metrics.purchases, spend: ad.metrics.spend }));
    ads.forEach((ad, i) => { ad.share = next.shares[i]; if (next.stopped[i]) { ad.status = 'stopped'; ad.chance = null; } });
    const lines = moves.map((m) => `Ad ${m.ad} (${styleName(ads.find((a) => a.letter === m.ad).style)}): ${Math.round(m.from * 100)}% to ${Math.round(m.to * 100)}% of daily budget${m.stopped ? ', stopped' : ''}. So far ${rupees(m.spend)} spent, ${m.purchases} purchases, ROAS ${times(m.roas)}`);
    const stopped = moves.filter((m) => m.stopped).map((m) => m.ad);
    this.event('budget', 'system', `Day ${day}: budget moved${stopped.length ? `, ad ${stopped.join(' and ')} stopped` : ''}.`, { data: { day, moves }, quiet: true });
    this.memory.push(`Budget after day ${day}:\n${lines.join('\n')}`);
    this.save();
    const reply = await this.maybe('analyst', 'analyst', `Explaining day ${day}`, ask.explain({ day, moves: lines }));
    if (reply) this.event('message', 'analyst', reply.message, { to: 'team' });
    return next.shares;
  }

  async makeImage(ad) {
    const product = brand.products.find((p) => p.id === ad.product);
    try {
      const picture = await this.llm.image(
        `Photograph for a perfume advertisement. Keep the bottle from the reference picture exactly as it is, including its shape, brass cap, liquid colour and blank label. Scene: ${ad.scene} Natural light, realistic, shot on a 50mm lens. No text, letters, logos, prices or faces. Only one perfume bottle.`,
        fs.readFileSync(new URL(`../data/products/${product.id}.jpg`, import.meta.url)),
        this.cancel.signal,
      );
      if (picture) {
        await this.store.saveImage(this.id, ad.id, picture);
        this.spend('images', picture.cost);
      }
      ad.image = picture ? 'ready' : 'fallback';
    } catch (error) {
      console.error(`[run ${this.id}] image ${ad.id}: ${error.message}`);
      ad.image = 'fallback';
    }
    for (const other of this.view.ads) if (other.imageOf === ad.id) other.image = ad.image;
    this.save();
  }

  async learn(n) {
    this.step('Learn');
    const rows = this.adRows();
    const found = await this.must('analyst', 'analyst', 'Drawing lessons', ask.proposeLessons({ rows, past: this.past }));
    const proposed = found.lessons.slice(0, 5);
    this.event('message', 'analyst', found.message, { to: 'lead', data: { proposed } });
    const reply = await this.must('lead', 'lead', 'Saving lessons', ask.saveLessons({ lessons: proposed, round: n, rows: this.adRows(n), target: this.brief.targetRoas, views: this.views }));
    const saved = [];
    for (const { number, confidence } of reply.saved) {
      const lesson = proposed[Math.round(number) - 1];
      const same = (l) => l.style === lesson.style && l.audience === lesson.audience && l.versus === lesson.versus;
      if (!lesson || saved.length === 3 || saved.some(same)) continue;
      const entry = { id: randomUUID(), runId: this.id, market: this.brief.market, round: n, at: Date.now(), ...lesson, text: clip(lesson.text, 240), evidence: clip(lesson.evidence, 300), confidence };
      this.lessons = this.lessons.filter((l) => !same(l));
      // Kept on record so the founder can look again, but not used while they disagree with it.
      if (!this.rejected(entry)) this.lessons.push(entry);
      this.newLessons = this.newLessons.filter((l) => !same(l));
      this.newLessons.push(entry);
      saved.push(entry);
    }
    this.view.lessons = this.newLessons;
    this.event('lessons', 'lead', reply.message, { to: 'team', data: { lessons: saved } });
    this.memory.push(`Lead after round ${n}: ${reply.message}\nLessons saved:\n${ask.lessonsText(saved.filter((l) => !this.rejected(l)))}`);
    this.save();
  }

  finish() {
    const { view } = this;
    view.lessons = this.newLessons.map((l) => ({ ...l, check: checkLesson(this.market, l) }));
    this.store.saveLessons(view.lessons);
    const rounds = this.rounds.map((r) => ({ ...r, pool: r.pool.map((i) => this.simAd(i)) }));
    view.result = {
      ...view.totals, target: this.brief.targetRoas, comparison: compareWithRandom({ market: this.market, rounds, seed: this.seed }),
      rounds: [1, 2].map((n) => summarise(view.ads.filter((a) => a.round === n).flatMap((a) => a.days)).roas),
      // Shown after the run so viewers can see what the agents were working against.
      tastes: STYLES.map((s) => ({ style: s.id, ...Object.fromEntries(AUDIENCES.map((a) => [a, this.market.taste[s.id][a]])) })),
    };
    view.status = 'done';
    this.event('system', 'system', 'Campaign finished.');
  }

  // --- Small helpers ---------------------------------------------------------------------------

  roundBudget(n) {
    const first = Math.round(this.brief.budget * 0.4);
    return n === 1 ? first : this.brief.budget - first;
  }

  simAd({ id, style, audience, product, wording, ideaId }) {
    const source = this.rounds.flatMap((r) => r?.pool ?? []).find((i) => i.id === (ideaId ?? id));
    return { id, style, audience, product, wording: wording ?? source?.wording };
  }

  adRows(round) {
    return this.view.ads.filter((a) => !round || a.round === round).map((a) => ({ id: a.id, style: a.style, audience: a.audience, product: a.product, ...a.metrics }));
  }

  /** Everything that has run and can be seen by the agents: past ads and this campaign's ads. */
  allRows() {
    return [...this.past, ...this.adRows()];
  }

  pickData(picks) {
    return picks.map(({ id, reason, idea }) => ({ id, reason: clip(reason, 300), headline: idea.headline, style: idea.style, audience: idea.audience }));
  }

  memoryText() {
    return this.memory.slice(-70).join('\n').slice(-24000);
  }
}
