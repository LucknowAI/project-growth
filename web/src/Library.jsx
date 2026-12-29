import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { rupees, useLoad } from './lib.js';
import { Button, Loading, Page, Problem, useMeta } from './ui.jsx';
import { LessonTable } from './Results.jsx';

export function Lessons() {
  const { data, error, reload } = useLoad('/lessons');
  if (error && !data) return <Problem error={error} retry={reload} />;
  return (
    <Page title="Lessons">
      {!data ? <Loading /> : data.lessons.length === 0 ? <div className="empty"><h2>No lessons yet</h2><p>Lessons are saved when a campaign finishes.</p></div> : <LessonTable lessons={data.lessons} showMarket showYours />}
    </Page>
  );
}

export function Brand() {
  const { brand } = useMeta();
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
    </Page>
  );
}

const day = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const minute = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const Source = ({ url, label = 'Source' }) => <a href={url} target="_blank" rel="noreferrer" className="source">{label}<ExternalLink size={13} aria-hidden /></a>;

function News() {
  const { data, error, reload } = useLoad('/news');
  const [all, setAll] = useState(false);
  if (error && !data) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  if (!data.items.length) return <div className="news-foot"><span className="quiet">The news could not be loaded. Campaigns will use the saved library until it is back.</span><Button onClick={reload}>Try again</Button></div>;
  return (
    <>
      <ul className="news">{(all ? data.items : data.items.slice(0, 8)).map((n) => (
        <li key={n.id}><a href={n.url} target="_blank" rel="noreferrer">{n.title}</a><span>{n.source}, {day.format(n.at)}</span></li>
      ))}</ul>
      <div className="news-foot">
        {data.items.length > 8 && <Button onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${data.items.length}`}</Button>}
        <span className="quiet">Checked {minute.format(data.checkedAt)}</span>
      </div>
    </>
  );
}

export function Research() {
  const { campaigns, competitors } = useMeta();
  return (
    <Page title="Research">
      <section className="block">
        <h2>Advertising news</h2>
        <News />
      </section>
      <section className="block">
        <h2>Campaign library</h2>
        <div className="table-wrap"><table className="table library"><thead><tr><th>Campaign</th><th>Industry</th><th>Idea behind it</th><th>Known for</th><th><span className="sr">Source</span></th></tr></thead>
          <tbody>{campaigns.map((c) => <tr key={c.id}><td><b>{c.brand}</b><small>{c.title}, {c.year}</small></td><td>{c.industry}</td><td>{c.idea}</td><td>{c.recognition}</td><td><Source url={c.source} /></td></tr>)}</tbody></table></div>
      </section>
      <section className="block">
        <h2>Competitor messages</h2>
        <div className="table-wrap"><table className="table"><thead><tr><th>Brand</th><th>Message</th><th>Idea behind it</th><th><span className="sr">Source</span></th></tr></thead>
          <tbody>{competitors.map((c) => <tr key={c.line}><td>{c.brand}</td><td><b>{c.line}</b></td><td>{c.idea}</td><td><Source url={c.source} /></td></tr>)}</tbody></table></div>
      </section>
    </Page>
  );
}
