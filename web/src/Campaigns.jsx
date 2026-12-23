import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, dateTime, go, isActive, rupees, times, useLoad } from './lib.js';
import { Button, Link, Loading, Notice, Page, Problem, Status, Tag, useMeta, useNames } from './ui.jsx';

export function Campaigns() {
  const { data, error, reload } = useLoad('/runs');
  const names = useNames();
  const running = data?.runs.some((r) => isActive(r.status));
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(reload, 3000);
    return () => clearInterval(timer);
  }, [running, reload]);
  if (error && !data) return <Problem error={error} retry={reload} />;
  return (
    <Page title="Campaigns" actions={<Button kind="primary" icon={Plus} onClick={() => go('/campaigns/new')}>New campaign</Button>}>
      {!data ? <Loading /> : data.runs.length === 0 ? (
        <div className="empty"><h2>No campaigns yet</h2><p>Set a goal and a budget to start one.</p><Button onClick={() => go('/campaigns/new')}>New campaign</Button></div>
      ) : (
        <div className="table-wrap">
          <table className="table rows">
            <thead><tr><th>Campaign</th><th>Status</th><th className="num">Budget</th><th className="num">Spent</th><th className="num">ROAS</th><th className="num">Target</th><th>Started</th></tr></thead>
            <tbody>
              {data.runs.map((r) => (
                <tr key={r.id} onClick={(e) => !e.target.closest('a') && go(`/campaigns/${r.id}`)}>
                  <td><Link to={`/campaigns/${r.id}`} className="row-link">{r.brief.occasion}</Link><small>{names.product(r.brief.product)}, {names.market(r.brief.market)}</small></td>
                  <td><span className="tags"><Status run={r} />{r.recorded && <Tag>Recorded</Tag>}</span></td>
                  <td className="num">{rupees(r.brief.budget)}</td>
                  <td className="num">{rupees(r.totals.spend)}</td>
                  <td className={`num ${r.status === 'done' && r.totals.roas != null ? (r.totals.roas >= r.brief.targetRoas ? 'good' : 'bad') : ''}`}>{times(r.totals.roas)}</td>
                  <td className="num">{times(r.brief.targetRoas)}</td>
                  <td>{dateTime(r.startedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}

const OCCASIONS = ['Valentine’s Day', 'Holi', 'Raksha Bandhan', 'Diwali', 'New Year', 'Everyday'];

export function NewCampaign() {
  const { brand, markets } = useMeta();
  const [form, setForm] = useState({ occasion: 'Valentine’s Day', budget: '1,00,000', targetRoas: '2.5', product: 'all', market: markets[0].id, notes: '' });
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => { setForm((f) => ({ ...f, [key]: e.target.value })); setErrors((x) => ({ ...x, [key]: undefined })); };
  const budget = Number(form.budget.replace(/[^\d.]/g, ''));
  const target = Number(form.targetRoas);

  const submit = async (e) => {
    e.preventDefault();
    const found = {};
    if (form.occasion.trim().length < 2) found.occasion = 'Enter an occasion.';
    if (!Number.isInteger(budget) || budget < 20000 || budget > 1000000) found.budget = 'Enter an amount from ₹20,000 to ₹10,00,000.';
    if (!(target >= 1 && target <= 10)) found.targetRoas = 'Enter a number from 1 to 10.';
    setErrors(found);
    if (Object.keys(found).length) return document.getElementById(Object.keys(found)[0])?.focus();
    setBusy(true);
    setFailure('');
    try {
      const { id } = await api('/runs', { ...form, occasion: form.occasion.trim(), budget, targetRoas: target });
      return go(`/campaigns/${id}`);
    } catch (error) {
      setFailure(error.message);
      return setBusy(false);
    }
  };
  const field = (key, label, input, hint) => (
    <div className="field">
      <label htmlFor={key}>{label}</label>
      {input({ id: key, value: form[key], onChange: set(key), 'aria-invalid': Boolean(errors[key]), 'aria-describedby': `${key}-hint` })}
      <p id={`${key}-hint`} className={errors[key] ? 'field-error' : 'hint'}>{errors[key] ?? hint}</p>
    </div>
  );
  return (
    <Page title="New campaign" narrow>
      <form className="form" onSubmit={submit} noValidate>
        {field('occasion', 'Occasion', (p) => <><input {...p} maxLength={60} list="occasions" /><datalist id="occasions">{OCCASIONS.map((o) => <option key={o} value={o} />)}</datalist></>)}
        <div className="pair">
          {field('budget', 'Budget', (p) => <div className="affix"><span>₹</span><input {...p} inputMode="numeric" onBlur={() => budget && setForm((f) => ({ ...f, budget: budget.toLocaleString('en-IN') }))} /></div>, 'Two rounds of 7 days')}
          {field('targetRoas', 'Target ROAS', (p) => <div className="affix end"><input {...p} inputMode="decimal" /><span>x</span></div>, 'Sales for every ₹1 of ads')}
        </div>
        <div className="pair">
          {field('product', 'Product', (p) => <select {...p}><option value="all">All products</option>{brand.products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>)}
          {field('market', 'Simulated customers', (p) => <select {...p}>{markets.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>, 'Each market has different tastes')}
        </div>
        {field('notes', 'Notes for the team', (p) => <textarea {...p} rows={4} maxLength={600} />, 'Optional. Stock, timing, anything to avoid.')}
        {failure && <Notice tone="bad">{failure}</Notice>}
        <div className="form-actions"><Button kind="primary" type="submit" busy={busy}>{busy ? 'Starting' : 'Start campaign'}</Button><Button onClick={() => go('/')}>Cancel</Button></div>
      </form>
    </Page>
  );
}
