import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, Check, ChevronRight, Pause, Play, SendHorizontal, Square } from 'lucide-react';
import { api, clock, count, duration, isActive, percent, rupees, times, useRun } from './lib.js';
import { AdImage, Avatar, Button, Link, Loading, Notice, Problem, Status, Tag, useAgent, useMeta, useNames } from './ui.jsx';
import { AdPanel, AgentPanel, EventDetail } from './Detail.jsx';
import { Results, RoasChart } from './Results.jsx';
import { Review } from './Review.jsx';

export function Campaign({ id }) {
  const { run: state, events, error, offline, refresh, skew } = useRun(id);
  // Agents refer to ideas by id. People see headlines.
  const headlines = useMemo(() => Object.fromEntries(events.flatMap((e) => e.data?.ideas ?? []).map((i) => [i.id, i.headline])), [events]);
  const run = state && { ...state, headlines };
  const [tab, setTab] = useState(null);
  const [panel, setPanel] = useState(null);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [reviewed, setReviewed] = useState(null);
  useEffect(() => { if (run) document.title = `${run.brief.occasion} · Growth`; }, [run?.brief.occasion]);
  if (!run) return error ? <Problem error={error} retry={error.status === 404 ? null : refresh} /> : <Loading />;

  const active = isActive(run.status);
  const finished = run.status === 'done';
  const current = tab ?? (finished ? 'results' : 'live');
  const act = async (action) => {
    setBusy(true);
    setFailure('');
    try { await api(`/runs/${id}/${action}`, {}); } catch (e) { setFailure(e.message); }
    await refresh();
    setBusy(false);
  };
  const tabs = [['live', 'Activity'], ['ads', `Ads${run.ads.length ? ` (${run.ads.length})` : ''}`], ...(finished ? [['results', 'Results'], ['review', `Your review${reviewed ? ` (${reviewed.done} of ${reviewed.total})` : ''}`]] : [])];

  return (
    <div className="campaign">
      <header className="page-head">
        <div>
          <nav className="crumbs" aria-label="Breadcrumb"><Link to="/">Campaigns</Link><ChevronRight size={14} aria-hidden /></nav>
          <h1>{run.brief.occasion}</h1>
          <span className="tags"><Status run={run} />{run.recorded && <Tag>Recorded</Tag>}</span>
        </div>
        {active && stopping && (
          <div className="actions" role="group" aria-label="Stop campaign">
            <span>Stop for good?</span>
            <Button kind="danger" busy={busy} autoFocus onClick={() => act('stop').then(() => setStopping(false))}>Stop campaign</Button>
            <Button onClick={() => setStopping(false)}>Keep running</Button>
          </div>
        )}
        {active && !stopping && (
          <div className="actions">
            {run.status === 'paused' ? <Button kind="primary" icon={Play} busy={busy} onClick={() => act('resume')}>Resume</Button> : <Button icon={Pause} busy={busy} onClick={() => act('pause')}>Pause</Button>}
            <Button icon={Square} busy={busy} onClick={() => setStopping(true)}>Stop</Button>
          </div>
        )}
      </header>
      {offline && <Notice>Connection lost. Trying again.</Notice>}
      {failure && <Notice tone="bad">{failure}</Notice>}
      {run.error && <Notice tone="bad" action={run.status === 'paused' && <Button onClick={() => act('resume')}>Resume</Button>}>{run.error}</Notice>}
      {run.status === 'interrupted' && <Notice>The app restarted while this campaign was running, so it did not finish.</Notice>}
      <Goal run={run} />
      <div className="tabs" role="tablist">
        {tabs.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={current === key} onClick={() => setTab(key)}>{label}</button>)}
        <Steps run={run} active={active} />
      </div>
      {current === 'live' && <Live run={run} events={events} active={active} open={setPanel} skew={skew} refresh={refresh} />}
      {current === 'ads' && <AdsTable run={run} open={setPanel} />}
      {current === 'results' && reviewed?.lessonsLeft > 0 && <Notice action={<Button onClick={() => setTab('review')}>Review</Button>}>{reviewed.lessonsLeft === 1 ? 'The team learned 1 lesson. Do you agree with it?' : `${reviewed.lessonsLeft} of the team’s lessons are waiting for your view.`}</Notice>}
      {current === 'results' && <Results run={run} open={setPanel} />}
      {/* Stays mounted so text that is not saved yet survives a look at another tab. */}
      {finished && <div hidden={current !== 'review'}><Review run={run} onProgress={setReviewed} /></div>}
      {panel?.agent && <AgentPanel run={run} events={events} id={panel.agent} onClose={() => setPanel(null)} />}
      {panel?.ad && <AdPanel run={run} ad={run.ads.find((a) => a.id === panel.ad)} onClose={() => setPanel(null)} />}
    </div>
  );
}

// A new key remounts the number, which replays its short entrance when the value changes.
const Figure = ({ children }) => <strong><span className="tick" key={children}>{children}</span></strong>;

function Goal({ run }) {
  const { totals, brief } = run;
  const progress = Math.min(1, (totals.roas ?? 0) / brief.targetRoas);
  const spent = totals.spend / brief.budget;
  const started = totals.spend > 0;
  return (
    <dl className="goal">
      <div className="goal-main">
        <dt>ROAS</dt>
        <dd><Figure>{times(totals.roas, 2)}</Figure><span>of {times(brief.targetRoas)} target</span></dd>
        <div className="bar" role="img" aria-label={`${percent(progress)} of target`}><i className={started && progress >= 1 ? 'good' : ''} style={{ width: `${progress * 100}%` }} /></div>
      </div>
      <div>
        <dt>Spend</dt>
        <dd><Figure>{rupees(totals.spend)}</Figure><span>of {rupees(brief.budget)}</span></dd>
        <div className="bar" role="img" aria-label={`${percent(spent)} of budget spent`}><i className="neutral" style={{ width: `${spent * 100}%` }} /></div>
      </div>
      <div><dt>Simulated sales</dt><dd><Figure>{started ? rupees(totals.value) : '–'}</Figure>{started && <span>{count(totals.purchases)} orders</span>}</dd></div>
      <div><dt title="Customer acquisition cost">CAC</dt><dd><Figure>{rupees(totals.cac)}</Figure>{totals.cac != null && <span>per new customer</span>}</dd></div>
      <div><dt>Day</dt><dd><Figure>{run.day ? (run.round - 1) * 7 + run.day : (run.round - 1) * 7 || '–'}</Figure><span>of 14</span></dd></div>
    </dl>
  );
}

function Steps({ run, active }) {
  const { steps } = useMeta();
  const at = steps.indexOf(run.step);
  if (!active && run.status !== 'done') return null;
  return (
    <ol className="steps" aria-label={`Round ${run.round} of 2`}>
      <li className="round">Round {run.round} of 2</li>
      {steps.map((s, i) => {
        const done = run.status === 'done' || i < at;
        return <li key={s} className={done ? 'done' : i === at ? 'now' : ''} aria-current={!done && i === at ? 'step' : undefined}>{done && <Check size={13} strokeWidth={2.4} aria-hidden />}{s}</li>;
      })}
    </ol>
  );
}

function Live({ run, events, active, open, skew, refresh }) {
  return (
    <div className="columns">
      <Team run={run} open={open} />
      <section className="activity" aria-label="Activity">
        <Feed events={events} run={run} open={open} />
        {run.question && <Question key={run.question.id} run={run} skew={skew} refresh={refresh} />}
        {active && !run.question && <Composer id={run.id} refresh={refresh} />}
      </section>
      <section className="side" aria-label="Ads">
        {run.ads.length === 0 ? <Brief run={run} events={events} /> : <><h2 className="side-title">Ads</h2><AdList run={run} open={open} /></>}
        {run.series.length > 1 && <div className="side-chart"><h2 className="side-title">ROAS by day</h2><RoasChart run={run} height={170} /></div>}
      </section>
    </div>
  );
}

function Brief({ run, events }) {
  const names = useNames();
  const { brief } = run;
  const answers = events.filter((e) => e.answers).flatMap((e) => e.answers);
  const rows = [['Product', names.product(brief.product)], ['Customers', names.market(brief.market)], ...(brief.notes ? [['Notes', brief.notes]] : [])];
  return (
    <>
      <h2 className="side-title">Brief</h2>
      <dl className="facts narrow">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {answers.length > 0 && <><h2 className="side-title spaced">Your answers</h2><dl className="answers">{answers.map((x) => <div key={x.q}><dt>{x.q}</dt><dd>{x.a}</dd></div>)}</dl></>}
    </>
  );
}

function Team({ run, open }) {
  const { creatives } = useMeta();
  const agent = useAgent();
  const row = (id) => {
    const member = run.team[id];
    const { name } = agent(id);
    return (
      <li key={id} className={member.status}>
        <button type="button" onClick={() => open({ agent: id })}>
          <Avatar id={id} />
          <span className="who"><b>{name}</b><small>{{ idle: 'Not started', failed: 'No response', done: 'Done' }[member.status] ?? member.task}</small></span>
          <i className={`state ${member.status}`} role="img" aria-label={member.status} />
        </button>
      </li>
    );
  };
  const finished = creatives.filter((c) => run.team[c.id].status === 'done').length;
  return (
    <section className="team" aria-label="Team">
      <h2 className="side-title">Team</h2>
      <ul>{['lead', 'analyst', 'researcher', 'critic', 'panel'].map(row)}</ul>
      <h2 className="side-title">Creatives <span>{finished ? `${finished} of ${creatives.length} done` : ''}</span></h2>
      <ul className="small">{creatives.map((c) => row(c.id))}</ul>
    </section>
  );
}

function Feed({ events, run, open }) {
  const box = useRef(null);
  const [stuck, setStuck] = useState(true);
  const length = events.length;
  useLayoutEffect(() => { if (stuck && box.current) box.current.scrollTop = box.current.scrollHeight; }, [length, stuck, run.question?.id]);
  const onScroll = () => { const b = box.current; setStuck(b.scrollHeight - b.scrollTop - b.clientHeight < 80); };
  const working = Object.entries(run.team).filter(([, m]) => m.status === 'working');
  const agent = useAgent();
  const shown = useMemo(() => events.filter((e) => e.type !== 'user' || e.text), [events]);
  return (
    <div className="feed-wrap">
      <div className="feed" ref={box} onScroll={onScroll} tabIndex={0} role="log" aria-label="Messages">
        {shown.map((e) => <Item key={e.seq} event={e} run={run} open={open} />)}
        {run.status === 'running' && working.length > 0 && !run.question && (
          <p className="busy"><span className="dots" aria-hidden><i /><i /><i /></span>{working.length > 2 ? `${working.length} agents working` : `${working.map(([id]) => agent(id).name).join(' and ')} working`}</p>
        )}
      </div>
      {!stuck && <button type="button" className="jump" onClick={() => setStuck(true)}><ArrowDown size={14} aria-hidden />Latest</button>}
    </div>
  );
}

function Item({ event: e, run, open }) {
  const agent = useAgent();
  if (e.type === 'step') return <div className="divider"><span>{e.text}, round {e.round}</span></div>;
  if (e.agent === 'system') return <div className="note"><p>{e.text}</p><EventDetail event={e} run={run} open={open} /></div>;
  const from = agent(e.agent);
  return (
    <article className="item">
      <Avatar id={e.agent} />
      <div>
        <header>
          {e.agent === 'user' ? <b>You</b> : <button type="button" className="name" onClick={() => open({ agent: e.agent })}>{e.persona ?? from.name}</button>}
          {e.persona && <span className="to">Customer panel</span>}
          {e.to && !e.persona && <span className="to"><ArrowRight size={12} aria-label="to" />{agent(e.to).name}</span>}
          <time dateTime={new Date(e.at).toISOString()}>{clock(e.at)}</time>
        </header>
        {e.answers ? <dl className="answers">{e.answers.map((x) => <div key={x.q}><dt>{x.q}</dt><dd>{x.a}</dd></div>)}</dl> : <p>{e.text}</p>}
        <EventDetail event={e} run={run} open={open} />
      </div>
    </article>
  );
}

function Question({ run, skew, refresh }) {
  const { items, deadline, id } = run.question;
  const [answers, setAnswers] = useState(items.map(() => ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [left, setLeft] = useState(null);
  useEffect(() => {
    if (!deadline) return undefined;
    const tick = () => setLeft(Math.max(0, deadline - Date.now() - skew));
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [deadline, skew]);
  const set = (i, v) => setAnswers((a) => a.map((x, j) => (j === i ? v : x)));
  const send = async (values) => {
    setBusy(true);
    setError('');
    try { await api(`/runs/${run.id}/messages`, { questionId: id, answers: values }); await refresh(); } catch (e) { setError(e.message); setBusy(false); }
  };
  return (
    <form className="question" onSubmit={(e) => { e.preventDefault(); send(answers); }}>
      <header><h2>The Lead needs some information</h2>{left != null && <span>{run.status === 'paused' ? 'Paused' : `Continues in ${duration(left)}`}</span>}</header>
      <div className="question-body">
        {items.map((q, i) => (
          <fieldset key={q.text}>
            <legend>{q.text}</legend>
            {q.options.length > 0 && <div className="chips">{q.options.map((o) => <button key={o} type="button" aria-pressed={answers[i] === o} onClick={() => set(i, answers[i] === o ? '' : o)}>{o}</button>)}</div>}
            <input value={answers[i]} maxLength={400} onChange={(e) => set(i, e.target.value)} aria-label={`Answer: ${q.text}`} placeholder="Type an answer" />
          </fieldset>
        ))}
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="form-actions"><Button kind="primary" type="submit" busy={busy} disabled={!answers.some((a) => a.trim())}>Send answers</Button><Button busy={busy} onClick={() => send([])}>Skip</Button></div>
    </form>
  );
}

function Composer({ id, refresh }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError('');
    try { await api(`/runs/${id}/messages`, { text }); setText(''); await refresh(); } catch (err) { setError(err.message); }
    setBusy(false);
  };
  return (
    <form className="composer" onSubmit={send}>
      <input value={text} maxLength={600} onChange={(e) => setText(e.target.value)} placeholder="Add information for the Lead" aria-label="Add information for the Lead" />
      <button type="submit" className="icon-button send" aria-label="Send" disabled={busy || !text.trim()}><SendHorizontal size={17} /></button>
      {error && <p className="field-error" role="alert">{error}</p>}
    </form>
  );
}

const adState = (ad) => (ad.status === 'stopped' ? <Tag tone="bad">Stopped</Tag> : ad.keptFrom ? <Tag>Kept from round 1</Tag> : null);

function AdList({ run, open }) {
  const names = useNames();
  const rounds = [...new Set(run.ads.map((a) => a.round))].reverse();
  return rounds.map((n) => (
    <div key={n} className="ad-group">
      {rounds.length > 1 && <h3>Round {n}</h3>}
      <ul className="ad-list">
        {run.ads.filter((a) => a.round === n).map((ad) => (
          <li key={ad.id}>
            <button type="button" onClick={() => open({ ad: ad.id })} className={ad.status === 'stopped' ? 'off' : ''}>
              <AdImage runId={run.id} ad={ad} />
              <span className="ad-copy">
                <b><span className="letter">{ad.letter}</span>{ad.headline}</b>
                <small>{names.style(ad.style)}, {ad.audience}</small>
                <span className="ad-share"><span className="bar"><i className="neutral" style={{ width: `${ad.share * 100}%` }} /></span><small>{ad.status === 'stopped' ? 'Stopped' : `${percent(ad.share)} of budget`}</small></span>
              </span>
              <span className={`ad-roas ${ad.metrics.roas == null ? '' : ad.metrics.roas >= run.brief.targetRoas ? 'good' : ''}`}><b>{times(ad.metrics.roas)}</b><small>{count(ad.metrics.purchases)} sold</small></span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  ));
}

function AdsTable({ run, open }) {
  const names = useNames();
  if (!run.ads.length) return <div className="empty"><h2>No ads yet</h2><p>The Lead chooses four ads after the review step.</p></div>;
  return (
    <div className="table-wrap">
      <table className="table rows ads">
        <thead><tr><th>Ad</th><th>Style</th><th>Audience</th><th className="num">Spend</th><th className="num">Click rate</th><th className="num">Orders</th><th className="num">CAC</th><th className="num">ROAS</th><th className="num" title="Chance of being the best ad in its round">Best ad</th></tr></thead>
        {[1, 2].filter((n) => run.ads.some((a) => a.round === n)).map((n) => (
          <tbody key={n}>
            <tr className="group"><th colSpan={9} scope="rowgroup">Round {n}</th></tr>
            {run.ads.filter((a) => a.round === n).map((ad) => (
              <tr key={ad.id} onClick={(e) => !e.target.closest('button') && open({ ad: ad.id })}>
                <td><div className="ad-cell"><AdImage runId={run.id} ad={ad} /><span><button type="button" className="row-link" onClick={() => open({ ad: ad.id })}>{ad.letter}. {ad.headline}</button><small>{names.product(ad.product)} {adState(ad)}</small></span></div></td>
                <td>{names.style(ad.style)}</td><td>{ad.audience}</td>
                <td className="num">{rupees(ad.metrics.spend)}</td><td className="num">{percent(ad.metrics.ctr, 2)}</td>
                <td className="num">{count(ad.metrics.purchases)}{ad.metrics.purchases < 8 && ad.metrics.spend > 0 && <small>early</small>}</td>
                <td className="num">{rupees(ad.metrics.cac)}</td>
                <td className={`num ${ad.metrics.roas == null ? '' : ad.metrics.roas >= run.brief.targetRoas ? 'good' : ''}`}><b>{times(ad.metrics.roas)}</b></td>
                <td className="num">{percent(ad.chance)}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
