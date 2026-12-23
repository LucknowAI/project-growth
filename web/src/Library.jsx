import React from 'react';
import { ExternalLink } from 'lucide-react';
import { rupees, useLoad } from './lib.js';
import { Loading, Page, Problem, useMeta } from './ui.jsx';
import { LessonTable } from './Results.jsx';

export function Lessons() {
  const { data, error, reload } = useLoad('/lessons');
  if (error && !data) return <Problem error={error} retry={reload} />;
  return (
    <Page title="Lessons">
      {!data ? <Loading /> : data.lessons.length === 0 ? <div className="empty"><h2>No lessons yet</h2><p>Lessons are saved when a campaign finishes.</p></div> : <LessonTable lessons={data.lessons} showMarket />}
    </Page>
  );
}

export function Brand() {
  const { brand, competitors } = useMeta();
  return (
    <Page title="Brand">
      <section className="block">
        <h2>{brand.name}</h2>
        <dl className="facts wide">
          <div><dt>Position</dt><dd>{brand.positioning}</dd></div>
          <div><dt>Tone</dt><dd>{brand.tone.join(', ')}</dd></div>
          <div><dt>Facts agents can use</dt><dd><ul>{brand.facts.map((f) => <li key={f.id}>{f.text}</li>)}</ul></dd></div>
          <div><dt>Never used in ads</dt><dd><ul>{brand.never.map((n) => <li key={n}>{n}</li>)}</ul></dd></div>
        </dl>
      </section>
      <section className="block">
        <h2>Products</h2>
        <ul className="products">{brand.products.map((p) => <li key={p.id}><img src={`/api/products/${p.id}/image`} alt={`${p.name} bottle`} /><div><b>{p.name}</b><span>{rupees(p.price)}</span></div><p>{p.description}</p></li>)}</ul>
      </section>
      <section className="block">
        <h2>Competitor messages</h2>
        <div className="table-wrap"><table className="table"><thead><tr><th>Brand</th><th>Message</th><th>Idea behind it</th><th><span className="sr">Source</span></th></tr></thead>
          <tbody>{competitors.map((c) => <tr key={c.line}><td>{c.brand}</td><td><b>{c.line}</b></td><td>{c.idea}</td><td><a href={c.source} target="_blank" rel="noreferrer" className="source">Source<ExternalLink size={13} aria-hidden /></a></td></tr>)}</tbody></table></div>
      </section>
    </Page>
  );
}
