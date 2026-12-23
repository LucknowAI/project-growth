import React from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { percent, times } from './lib.js';
import { Tag, useMeta, useNames } from './ui.jsx';

export function RoasChart({ run, height = 210 }) {
  const top = Math.max(run.brief.targetRoas, ...run.series.map((s) => s.roas ?? 0));
  return (
    <div role="img" aria-label={`ROAS to date by day, now ${times(run.totals.roas, 2)} against a target of ${times(run.brief.targetRoas)}`}>
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={run.series} margin={{ top: 14, right: 8, bottom: 0, left: -18 }}>
          <defs><linearGradient id="roas-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity={0.2} /><stop offset="1" stopColor="var(--accent)" stopOpacity={0} /></linearGradient></defs>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="day" type="number" domain={[1, 14]} ticks={[1, 4, 7, 10, 14]} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--muted)' }} />
          <YAxis domain={[0, Math.ceil(top + 0.3)]} allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--muted)' }} tickFormatter={(v) => `${v}x`} />
          <Tooltip cursor={{ stroke: 'var(--line-strong)' }} contentStyle={{ border: '1px solid var(--line)', borderRadius: 8, fontSize: 13, boxShadow: 'var(--shadow)' }} labelFormatter={(d) => `Day ${d}`} formatter={(v, name) => [times(v, 2), name]} />
          <ReferenceLine y={run.brief.targetRoas} stroke="var(--muted)" strokeDasharray="4 4" label={{ value: 'Target', position: 'insideTopRight', fontSize: 12, fill: 'var(--muted)' }} />
          <Area name="To date" dataKey="roas" stroke="var(--accent)" strokeWidth={2.25} fill="url(#roas-fill)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export const CHECK = { right: ['Right', 'good'], wrong: ['Wrong', 'bad'], unclear: ['Can’t tell', 'plain'] };

export function Results({ run }) {
  const { audiences } = useMeta();
  const names = useNames();
  const { result, lessons, brief } = run;
  const { comparison: c } = result;
  const met = result.roas >= brief.targetRoas;
  const rows = [['Agents’ picks', c.agents, 'accent'], ['Random picks', c.random, 'grey']];
  const max = Math.max(brief.targetRoas, c.agents, c.random) * 1.08;
  const gap = c.agents / c.random - 1;
  return (
    <div className="results">
      <section className="panel">
        <header><h2>ROAS by day</h2><Tag tone={met ? 'good' : 'bad'}>{met ? 'Target met' : 'Target missed'}</Tag></header>
        <RoasChart run={run} />
        <p className="quiet">Round 1 returned {times(result.rounds[0], 2)}. Round 2 returned {times(result.rounds[1], 2)}.</p>
      </section>
      <section className="panel">
        <header><h2>Agents against random choice</h2></header>
        <div className="versus">
          {rows.map(([label, value, tone]) => <div key={label}><span>{label}</span><div className="track"><i className={tone} style={{ width: `${(value / max) * 100}%` }} /><em style={{ left: `${(brief.targetRoas / max) * 100}%` }} /></div><b>{times(value, 2)}</b></div>)}
        </div>
        <p>{Math.abs(gap) < 0.02 ? 'The agents’ picks did no better or worse than random picks.' : `The agents’ picks returned ${percent(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'} than random picks and won ${percent(c.winRate)} of replays.`}</p>
        <p className="quiet">Average of {c.repeats} replays with the same ideas, customers and budget rule. The line marks the target.</p>
      </section>
      <section className="panel wide">
        <header><h2>Lessons</h2></header>
        {lessons.length === 0 ? <p className="quiet">No lessons were saved.</p> : <LessonTable lessons={lessons} />}
      </section>
      <section className="panel wide">
        <header><h2>What these customers prefer</h2></header>
        <p className="quiet">Hidden from the agents during the campaign. 1.0 is average.</p>
        <div className="table-wrap">
          <table className="table heat"><thead><tr><th>Style</th>{audiences.map((a) => <th key={a} className="num">{a}</th>)}</tr></thead>
            <tbody>{result.tastes.map((t) => <tr key={t.style}><td>{names.style(t.style)}</td>{audiences.map((a) => <td key={a} className="num" style={{ background: shade(t[a]) }}>{t[a].toFixed(1)}</td>)}</tr>)}</tbody></table>
        </div>
      </section>
    </div>
  );
}
const shade = (v) => (v >= 1 ? `rgba(21, 128, 84, ${Math.min(0.34, (v - 1) * 0.3)})` : `rgba(196, 50, 50, ${Math.min(0.26, (1 - v) * 0.4)})`);

export function LessonTable({ lessons, showMarket }) {
  const names = useNames();
  return (
    <div className="table-wrap">
      <table className="table"><thead><tr><th>Lesson</th>{showMarket && <th>Market</th>}<th>Confidence</th><th title="Compared with the simulated customers’ real preferences">Check</th></tr></thead>
        <tbody>{lessons.map((l) => <tr key={l.id}><td className="lesson"><b>{l.text}</b><small>{l.evidence}</small></td>{showMarket && <td>{names.market(l.market)}</td>}<td className="cap">{l.confidence}</td><td>{l.check ? <Tag tone={CHECK[l.check][1]}>{CHECK[l.check][0]}</Tag> : '–'}</td></tr>)}</tbody></table>
    </div>
  );
}
