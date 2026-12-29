import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { clock, count, percent, rupees, times } from './lib.js';
import { AdImage, Avatar, Drawer, Tag, useAgent, useMeta, useNames } from './ui.jsx';

const LEVEL = { high: 'bad', medium: 'warn', low: 'plain' };

function More({ label, children, start = false }) {
  const [open, setOpen] = useState(start);
  return (
    <div className="more">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown size={14} className={open ? 'up' : ''} aria-hidden />{label}</button>
      {open && <div className="more-body">{children}</div>}
    </div>
  );
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The working behind a message: ideas, scores, objections, picks, budget moves. */
export function EventDetail({ event: e, run, open, expanded = false }) {
  const names = useNames();
  const d = e.data;
  if (!d) return null;
  const headline = (id) => run.headlines?.[id] ?? id;
  const parts = [];
  if (d.ideas) parts.push(
    <ul key="ideas" className="ideas">{d.ideas.map((i) => (
      <li key={i.id} className={i.problems.length ? 'removed' : ''}><b>{i.headline}</b><p>{i.text}</p><small>{names.product(i.product)}, {i.audience}{i.problems.length > 0 && <span className="bad"> Removed: {i.problems.join(', ')}</span>}</small></li>
    ))}</ul>);
  if (d.picks) parts.push(
    <ol key="picks" className="picks">{d.picks.map((p) => <li key={p.id}><b>{p.headline}</b><small>{names.style(p.style)}, {p.audience}</small><p>{p.reason}</p></li>)}</ol>);
  if (d.replies?.some((r) => r.reply)) parts.push(<More key="replies" label={plural(d.replies.length, 'reply', 'replies') + ' to the Critic'} start={expanded}><dl className="pairs">{d.replies.map((r, i) => <div key={i}><dt>{r.objection}</dt><dd>{r.reply}</dd></div>)}</dl></More>);
  if (d.objections?.length) parts.push(<More key="objections" label={plural(d.objections.length, 'objection')} start={expanded}><ul className="lines">{d.objections.map((o, i) => <li key={i}><Tag tone={LEVEL[o.severity]}>{o.severity}</Tag><span><b>{headline(o.idea)}</b> {o.problem}</span></li>)}</ul></More>);
  if (d.doubts?.length) parts.push(<ul key="doubts" className="bullets">{d.doubts.map((x) => <li key={x}>{x}</li>)}</ul>);
  if (d.scores) parts.push(<More key="scores" label={plural(d.scores.length, 'score')} start={expanded}><ul className="scores">{[...d.scores].sort((a, b) => b.score - a.score).map((s) => <li key={s.id}><b>{s.score}</b><span>{headline(s.id)}<small>{s.reason}</small></span></li>)}</ul></More>);
  if (d.gaps?.length) parts.push(<More key="gaps" label={plural(d.gaps.length, 'gap')} start={expanded}><ul className="bullets">{d.gaps.map((g) => <li key={g.gap}><b>{g.gap}</b> {g.why}</li>)}</ul></More>);
  if (d.trends?.length) parts.push(<More key="trends" label={plural(d.trends.length, 'current trend')} start={expanded}><ul className="bullets">{d.trends.map((t) => <li key={t.trend}><b>{t.trend}</b> {t.use}<span className="sources">{t.links.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer">{l.title}</a>)}</span></li>)}</ul></More>);
  if (d.references?.length) parts.push(<More key="references" label={plural(d.references.length, 'idea') + ' from other brands'} start={expanded}><ul className="bullets">{d.references.map((r) => <li key={r.id}><b>{names.style(r.style)}</b> {r.idea}<span className="sources"><a href={r.url} target="_blank" rel="noreferrer">{r.brand}, {r.title}, {r.year}</a></span></li>)}</ul></More>);
  if (d.findings?.length) parts.push(<More key="findings" label={plural(d.findings.length, 'finding')} start={expanded}><ul className="lines">{d.findings.map((f) => <li key={f.finding}><Tag tone={f.strength === 'strong' ? 'good' : 'plain'}>{f.strength}</Tag><span><b>{f.finding}</b> {f.evidence}</span></li>)}</ul></More>);
  if (d.rows) parts.push(<More key="rows" label="Results used"><AdRows rows={d.rows} /></More>);
  if (d.brief) parts.push(<More key="brief" label="Full brief" start={expanded}><p className="prose">{d.brief}</p>{d.notes?.length > 0 && <Notes notes={d.notes} />}</More>);
  if (d.moves) parts.push(<Moves key="moves" moves={d.moves} run={run} open={open} />);
  if (d.removed) parts.push(<More key="removed" label="Show" start={expanded}><ul className="bullets">{d.removed.map((r) => <li key={r.id}><b>{r.headline}</b> {r.problems.join(', ')}</li>)}</ul></More>);
  if (d.views?.length) parts.push(<More key="views" label={plural(d.views.length, 'view')} start={expanded}><ul className="bullets">{d.views.map((v) => <li key={v}>{v}</li>)}</ul></More>);
  if (d.lessons?.length) parts.push(<ul key="lessons" className="lines">{d.lessons.map((l) => <li key={l.id}><Tag>{l.confidence}</Tag><span><b>{l.text}</b> {l.evidence}</span></li>)}</ul>);
  return parts.length ? <div className="detail">{parts}</div> : null;
}

function Notes({ notes }) {
  const agent = useAgent();
  return <dl className="pairs">{notes.map((n) => <div key={n.creative}><dt>{agent(n.creative).name}</dt><dd>{n.note}</dd></div>)}</dl>;
}

function AdRows({ rows }) {
  const names = useNames();
  return (
    <div className="table-wrap"><table className="table compact"><thead><tr><th>Style</th><th>Audience</th><th>Product</th><th className="num">Spend</th><th className="num">Orders</th><th className="num">ROAS</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id}><td>{names.style(r.style)}</td><td>{r.audience}</td><td>{names.product(r.product)}</td><td className="num">{rupees(r.spend)}</td><td className="num">{count(r.purchases)}</td><td className="num">{times(r.roas)}</td></tr>)}</tbody></table></div>
  );
}

function Moves({ moves, run, open }) {
  return (
    <table className="table compact moves"><thead><tr><th>Ad</th><th className="num">Orders</th><th className="num">ROAS</th><th className="num">Budget share</th></tr></thead>
      <tbody>{moves.map((m) => {
        const ad = run.ads.find((a) => a.letter === m.ad);
        const change = m.to - m.from;
        return (
          <tr key={m.ad}><td><button type="button" className="row-link" onClick={() => ad && open?.({ ad: ad.id })}>{m.ad}. {ad?.headline}</button></td><td className="num">{count(m.purchases)}</td><td className="num">{times(m.roas)}</td>
            <td className="num">{m.stopped ? <span className="bad">Stopped</span> : <>{percent(m.from)} to <b className={change > 0.005 ? 'good' : change < -0.005 ? 'bad' : ''}>{percent(m.to)}</b></>}</td></tr>
        );
      })}</tbody></table>
  );
}

export function AgentPanel({ run, events, id, onClose }) {
  const { models, creatives } = useMeta();
  const { name } = useAgent()(id);
  const own = events.filter((e) => e.agent === id && e.type !== 'step');
  const asked = events.filter((e) => e.to === id && e.agent === 'lead');
  const all = [...own, ...asked].sort((a, b) => a.seq - b.seq);
  const model = run.team[id].model ?? creatives.find((c) => c.id === id)?.model ?? models[id];
  return (
    <Drawer title={name} subtitle={model?.split('/')[1]} icon={<Avatar id={id} size={36} />} onClose={onClose}>
      {all.length === 0 ? <p className="quiet">Nothing from this agent yet.</p> : all.map((e) => (
        <section key={e.seq} className="entry">
          <header><b>{e.agent === id ? e.persona ?? name : 'Lead asked'}</b><span>Round {e.round}, {e.step}</span><time>{clock(e.at)}</time></header>
          <p>{e.text}</p>
          <EventDetail event={e} run={run} expanded />
        </section>
      ))}
    </Drawer>
  );
}

export function AdPanel({ run, ad, onClose }) {
  const names = useNames();
  const { brand } = useMeta();
  const m = ad.metrics;
  const facts = [['Style', names.style(ad.style)], ['Audience', ad.audience], ['Product', names.product(ad.product)], ['Shown per person', ad.frequency ? `${ad.frequency.toFixed(1)} times` : '–'], ['Orders', count(m.purchases)], ['CAC', rupees(m.cac)], ['Click rate', percent(m.ctr, 2)], ['Chance of best ad', percent(ad.chance)]];
  return (
    <Drawer title={`Ad ${ad.letter}`} subtitle={`Round ${ad.round}${ad.keptFrom ? `, kept from ad ${ad.keptFrom}` : ''}`} onClose={onClose}>
      <figure className="post">
        <figcaption><span className="post-mark">{brand.name[0]}</span><span><b>{brand.name}</b><small>Sponsored</small></span></figcaption>
        <AdImage runId={run.id} ad={ad} />
        <div className="post-copy"><b>{ad.headline}</b><p>{ad.text}</p></div>
      </figure>
      <div className="ad-figures"><div><strong className={m.roas >= run.brief.targetRoas ? 'good' : ''}>{times(m.roas, 2)}</strong><small>ROAS</small></div><div><strong>{rupees(m.spend)}</strong><small>Spend</small></div><div><strong>{ad.status === 'stopped' ? 'Stopped' : percent(ad.share)}</strong><small>Budget share</small></div></div>
      <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <h3>Why the Lead chose it</h3><p>{ad.reason}</p>
      {ad.image === 'none' && ad.scene && <><h3>Suggested photo</h3><p>{ad.scene}</p></>}
      {ad.days.length > 0 && <><h3>By day</h3><div className="table-wrap"><table className="table compact"><thead><tr><th>Day</th><th className="num">Spend</th><th className="num">Views</th><th className="num">Clicks</th><th className="num">Orders</th><th className="num">Sales</th></tr></thead>
        <tbody>{ad.days.map((d) => <tr key={d.day}><td>{d.day}</td><td className="num">{rupees(d.spend)}</td><td className="num">{count(d.impressions)}</td><td className="num">{count(d.clicks)}</td><td className="num">{count(d.purchases)}</td><td className="num">{rupees(d.value)}</td></tr>)}</tbody></table></div></>}
      {ad.image !== 'none' && <p className="quiet">The image is AI-generated and does not affect simulated results.</p>}
    </Drawer>
  );
}
