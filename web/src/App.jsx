import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, LogOut, Megaphone, Tag as TagIcon, Search } from 'lucide-react';
import { api, usePath } from './lib.js';
import { Button, Link, Loading, Meta, Notice, Problem } from './ui.jsx';
import { Campaigns, NewCampaign } from './Campaigns.jsx';
import { Campaign } from './Campaign.jsx';
import { Brand, Lessons, Research } from './Library.jsx';

const Mark = () => (
  <svg className="mark" viewBox="3 2 27 27" width="28" height="28" aria-hidden>
    <path d="M15.2 7.2A9.7 9.7 0 1 0 24.9 16.9H17.2" fill="none" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
    <path className="leaf" d="M18.6 13.3C18.6 7.6 22 4 28 4c0 6-3.6 9.3-9.4 9.3z" />
  </svg>
);

function Login({ onDone }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Sign in · Growth'; }, []);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await api('/login', { password }); onDone(); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <main className="login">
      <form onSubmit={submit}>
        <Mark />
        <h1>Sign in to Growth</h1>
        <label className="field"><span>Password</span>
          <input type="password" value={password} autoFocus autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(error)} aria-describedby="login-error" />
        </label>
        <p id="login-error" className="field-error" role="alert">{error}</p>
        <Button kind="primary" type="submit" busy={busy} disabled={!password}>{busy ? 'Signing in' : 'Sign in'}</Button>
      </form>
    </main>
  );
}

const NAV = [['/', 'Campaigns', Megaphone], ['/research', 'Research', Search], ['/lessons', 'Lessons', BookOpen], ['/brand', 'Brand', TagIcon]];

export function App() {
  const path = usePath();
  const [meta, setMeta] = useState(null);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState(null);
  const load = useCallback(() => {
    setError(null);
    api('/meta').then((m) => { setMeta(m); setSignedOut(false); }, (e) => { if (e.status !== 401) setError(e); });
  }, []);
  useEffect(() => {
    const out = () => setSignedOut(true);
    window.addEventListener('signed-out', out);
    load();
    return () => window.removeEventListener('signed-out', out);
  }, [load]);

  if (signedOut) return <Login onDone={load} />;
  if (error) return <main className="center"><Problem error={error} retry={load} /></main>;
  if (!meta) return <main className="center"><Loading rows={3} /></main>;

  const id = path.match(/^\/campaigns\/([\w-]+)$/)?.[1];
  const section = ['/research', '/lessons', '/brand'].find((p) => path.startsWith(p)) ?? '/';
  let page = <Campaigns />;
  if (id === 'new') page = <NewCampaign />;
  else if (id) page = <Campaign key={id} id={id} />;
  else if (section === '/research') page = <Research />;
  else if (section === '/lessons') page = <Lessons />;
  else if (section === '/brand') page = <Brand />;

  return (
    <Meta.Provider value={meta}>
      <div className="shell">
        <aside className="sidebar">
          <Link to="/" className="logo"><Mark /><span>Growth</span></Link>
          <nav aria-label="Main">
            {NAV.map(([to, label, Icon]) => (
              <Link key={to} to={to} aria-current={section === to ? 'page' : undefined}><Icon size={17} strokeWidth={1.9} aria-hidden /><span>{label}</span></Link>
            ))}
          </nav>
          <div className="account">
            <span className="workspace">{meta.brand.name}</span>
            <button type="button" className="icon-button" aria-label="Sign out" title="Sign out" onClick={() => api('/logout', {}).finally(() => setSignedOut(true))}><LogOut size={16} /></button>
          </div>
        </aside>
        <main className="main">
          {!meta.historySaved && <Notice>No database is connected. Campaigns will be lost when the app restarts.</Notice>}
          {page}
        </main>
      </div>
    </Meta.Provider>
  );
}
