import React, { useEffect, useState } from 'react';
import { api, useLoad } from './lib.js';
import { Button, Loading, Problem, Tag, useNames } from './ui.jsx';

const CHANGES = [['caption', 'The caption'], ['idea', 'The idea'], ['audience', 'The audience'], ['timing', 'The timing'], ['nothing', 'Nothing, run it again']];

/** The founder's own reading of a finished campaign. onProgress gets { done, total, lessonsLeft } whenever it changes. */
export function Review({ run, onProgress }) {
  const { data, error, reload } = useLoad(`/runs/${run.id}/review`);
  const [saved, setSaved] = useState(null);
  const names = useNames();
  const items = saved ?? data?.items;
  useEffect(() => {
    if (!items) return;
    const judged = items.filter((i) => i.kind !== 'campaign');
    onProgress({ done: judged.filter((i) => i.review).length, total: judged.length, lessonsLeft: judged.filter((i) => i.kind === 'lesson' && !i.review).length });
  }, [items, onProgress]);
  if (error && !items) return <Problem error={error} retry={reload} />;
  if (!items) return <Loading />;

  const save = async (target, body) => setSaved((await api(`/runs/${run.id}/review`, { target, ...body })).items);
  const of = (kind) => items.filter((i) => i.kind === kind);
  const cards = (kind) => <ul className="verdicts">{of(kind).map((i) => <Verdict key={i.target} item={i} save={save} />)}</ul>;
  return (
    <div className="review">
      <p className="review-intro">The team read the numbers. Now say where you see it differently. Your view is final: a lesson you disagree with is not used again, and your reasons go to the team at the start of the next campaign in {names.market(run.brief.market)}.</p>
      <section>
        <h2>What the team learned</h2>
        {of('lesson').length ? cards('lesson') : <p className="quiet">No lessons were saved.</p>}
      </section>
      <section>
        <h2>How each ad did</h2>
        {cards('ad')}
      </section>
      <section>
        <h2>Anything the numbers missed</h2>
        <Overall item={of('campaign')[0]} save={save} />
      </section>
    </div>
  );
}

/** Sends one change and keeps its state. */
function useSave(save, target) {
  const [state, setState] = useState({ busy: false, error: '', done: false });
  const send = async (body) => {
    setState({ busy: true, error: '', done: false });
    try { await save(target, body); setState({ busy: false, error: '', done: true }); return true; } catch (e) { setState({ busy: false, error: e.message, done: false }); return false; }
  };
  return { ...state, send, touch: () => setState((s) => ({ ...s, error: '', done: false })) };
}

const Saved = ({ show }) => <span className="saved" role="status">{show ? 'Saved' : ''}</span>;

function Verdict({ item, save }) {
  const start = { verdict: item.review?.verdict ?? null, change: item.review?.change ?? null, reason: item.review?.reason ?? '' };
  const [draft, setDraft] = useState(start);
  const { busy, error, done, send, touch } = useSave(save, item.target);
  const edit = (part) => { touch(); setDraft((d) => ({ ...d, ...part })); };
  const changed = Object.keys(start).some((k) => (k === 'reason' ? draft.reason.trim() !== start.reason : draft[k] !== start[k]));

  // Agreeing or taking a verdict back is complete in one click. Disagreeing needs a reason first.
  const choose = async (verdict) => {
    if (verdict === draft.verdict) {
      const before = draft;
      setDraft({ verdict: null, change: null, reason: '' });
      if (item.review && !await send({ verdict: null })) setDraft(before);
      return;
    }
    const next = { ...draft, verdict };
    edit({ verdict });
    if (verdict === 'agree') await send(next);
  };
  const id = `why-${item.target}`;
  return (
    <li>
      <div className="verdict-main">
        <div>
          <b>{item.letter && <span className="letter">{item.letter}</span>}{item.title}</b>
          {item.text && <p>{item.text}</p>}
          <small>{item.detail}</small>
        </div>
        <div className="chips" role="group" aria-label={`Your view on: ${item.title}`}>
          {[['agree', 'Agree'], ['disagree', 'Disagree']].map(([key, label]) => <button key={key} type="button" className={key} aria-pressed={draft.verdict === key} disabled={busy} onClick={() => choose(key)}>{label}</button>)}
        </div>
      </div>
      <p className="reading"><span>Team’s reading</span>{item.reading}</p>
      {item.earlier && !item.review && <p className="reading"><span>You, last time</span>{item.earlier.verdict === 'agree' ? 'You agreed with this' : 'You disagreed with this, so it is not being used'}{item.earlier.reason && `: “${item.earlier.reason}”`}</p>}
      {draft.verdict && (
        <form className="verdict-form" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
          {item.kind === 'ad' && (
            <fieldset>
              <legend>What would you change?</legend>
              <div className="chips">{CHANGES.map(([key, label]) => <button key={key} type="button" aria-pressed={draft.change === key} onClick={() => edit({ change: draft.change === key ? null : key })}>{label}</button>)}</div>
            </fieldset>
          )}
          <label htmlFor={id}>{draft.verdict === 'disagree' ? 'Why do you see it differently?' : 'Anything to add? (optional)'}</label>
          <textarea id={id} rows={2} maxLength={400} value={draft.reason} onChange={(e) => edit({ reason: e.target.value })} placeholder="In your own words, Hindi or English" />
          {error && <p className="field-error" role="alert">{error}</p>}
          <div className="form-actions"><Button kind="primary" type="submit" busy={busy} disabled={!changed || (draft.verdict === 'disagree' && !draft.reason.trim())}>Save</Button><Saved show={done && !changed} />{changed && !busy && <span className="quiet">Not saved yet</span>}</div>
        </form>
      )}
      {!draft.verdict && error && <p className="field-error" role="alert">{error}</p>}
    </li>
  );
}

function Overall({ item, save }) {
  const [text, setText] = useState(item.review?.reason ?? '');
  const { busy, error, done, send, touch } = useSave(save, item.target);
  const changed = text.trim() !== (item.review?.reason ?? '');
  return (
    <form className="verdict-form" onSubmit={(e) => { e.preventDefault(); send({ reason: text }); }}>
      <label htmlFor="overall">What should the team know before the next campaign?</label>
      <textarea id="overall" rows={3} maxLength={400} value={text} onChange={(e) => { touch(); setText(e.target.value); }} placeholder="For example: teach people how to choose a perfume before asking them to buy one" />
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="form-actions"><Button kind="primary" type="submit" busy={busy} disabled={!changed}>Save</Button><Saved show={done && !changed} />{changed && !busy && <span className="quiet">Not saved yet</span>}</div>
    </form>
  );
}

export const YOURS = { agree: ['You agree', 'good'], disagree: ['You disagree, not used', 'bad'] };
export const YourView = ({ verdict }) => (verdict ? <Tag tone={YOURS[verdict][1]}>{YOURS[verdict][0]}</Tag> : <span className="quiet">Not reviewed</span>);
