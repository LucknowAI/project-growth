// Stand-in models for tests. They answer every request with valid data and record the prompts.
export function stubLlm({ failRole, failCreative, badPicks = false, askFirst = true, questions = 1 } = {}) {
  const prompts = [];
  const seen = {};
  const idsIn = (text) => [...new Set([...text.matchAll(/\bR\d-\d\d\b/g)].map((m) => m[0]))];
  return {
    prompts,
    async chat(role, { system, user, schema }) {
      prompts.push({ role, text: `${system}\n${user}` });
      if (failRole === role) throw new Error('stub failure');
      const keys = Object.keys(schema.shape);
      const has = (k) => keys.includes(k);
      const reply = (data) => ({ data: schema.parse(data), cost: 0.001, model: 'stub' });
      const message = `${role} says something short.`;
      if (has('questions')) return reply({ message, questions: Array.from({ length: questions }, () => ({ text: 'Who matters most?', options: ['Students', 'Couples'] })) });
      if (has('gaps')) return reply({ message, crowded: ['romance'], gaps: [{ gap: 'self-gifting', why: 'nobody does it' }],
        trends: [{ trend: 'Brands use voices', use: 'Write a voice note', sources: ['N1', 'N2'] }, { trend: 'Made up', use: 'x', sources: ['N1', 'N99'] }],
        references: [{ source: 'C10', idea: 'A stain can be kind', style: 'nostalgia' }, { source: 'C99', idea: 'invented', style: 'rhyme' }] });
      if (has('findings')) return reply({ message, findings: [{ finding: 'x', evidence: 'y', strength: 'weak' }] });
      if (has('notes')) return reply({ message, brief: 'Make people smile.', notes: [{ creative: 'creative-1', note: 'Aim at 18-24' }] });
      if (has('ideas')) {
        if (failCreative && system.includes(`Your style is ${failCreative}`)) throw new Error('stub failure');
        const idea = (text) => ({ headline: 'Skip the roses', text, product: 'mogra', audience: '18-24', feeling: 'wry', scene: 'A desk', facts: ['B1', 'M1'] });
        return reply({ message, ideas: [idea('Mogra, at dusk.'), idea(system.includes('Rhyme') ? 'Lasts all day.' : 'For the one who stayed.')] });
      }
      if (has('action')) {
        seen.decide = (seen.decide ?? 0) + 1;
        const ids = idsIn(user.split('Ideas to choose from')[1]).filter((id) => user.includes(`${id} [`));
        const canAsk = schema.shape.action.options.includes('ask_agent');
        if (askFirst && canAsk && seen.decide === 1) return reply({ action: 'ask_agent', message, to: 'analyst', question: 'Is this enough data?', picks: [], replies: [] });
        const picks = badPicks ? ['R9-99', ids[0], ids[0]] : ids.slice(0, 4);
        return reply({ action: 'decide', message, to: '', question: '', picks: picks.map((id) => ({ id, reason: 'fits' })), replies: [{ objection: 'a', reply: 'b' }] });
      }
      if (has('scores')) {
        const scores = idsIn(user).map((id, i) => ({ id, score: (i % 9) + 1, reason: 'ok' }));
        return reply(has('message') ? { message, scores } : { scores });
      }
      if (has('objections')) {
        return reply({ message, objections: schema.shape.objections.element.type === 'string' ? ['Too similar'] : [{ idea: idsIn(user)[0], severity: 'high', problem: 'Unclear' }] });
      }
      if (has('lessons')) return reply({ message, lessons: [{ text: 'Contradiction works', audience: '18-24', style: 'contradiction', direction: 'better', versus: 'average', evidence: '9 purchases' }] });
      if (has('saved')) return reply({ message, saved: [{ number: 1, confidence: 'medium' }, { number: 9, confidence: 'low' }] });
      return reply({ message });
    },
    async image() { return { bytes: Buffer.alloc(2000, 1), type: 'image/jpeg', cost: 0 }; },
  };
}
