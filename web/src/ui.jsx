import React, { createContext, useContext, useEffect, useRef } from 'react';
import { ChartNoAxesColumn, Compass, PenLine, Search, ShieldAlert, SlidersHorizontal, User, Users, X } from 'lucide-react';
import { go } from './lib.js';

export const Meta = createContext(null);
export const useMeta = () => useContext(Meta);

export function Link({ to, children, ...rest }) {
  const click = (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    go(to);
  };
  return <a href={to} onClick={click} {...rest}>{children}</a>;
}

export function Button({ kind = 'secondary', icon: Icon, busy, children, ...rest }) {
  return (
    <button type="button" className={`button ${kind}`} disabled={busy || rest.disabled} {...rest}>
      {Icon && <Icon size={16} strokeWidth={1.9} aria-hidden />}
      {children}
    </button>
  );
}

const ROLES = {
  lead: ['Lead', Compass], researcher: ['Researcher', Search], analyst: ['Analyst', ChartNoAxesColumn], critic: ['Critic', ShieldAlert],
  panel: ['Customer panel', Users], creatives: ['Creatives', PenLine], team: ['Team', Users], user: ['You', User], system: ['System', SlidersHorizontal],
};
export function useAgent() {
  const { creatives } = useMeta();
  return (id) => {
    if (ROLES[id]) return { name: ROLES[id][0], Icon: ROLES[id][1] };
    return { name: creatives.find((c) => c.id === id)?.name ?? id, Icon: PenLine, creative: true };
  };
}
export function Avatar({ id, size = 28 }) {
  const { Icon } = useAgent()(id);
  return <span className={`avatar ${id === 'lead' ? 'lead' : ''} ${id === 'user' ? 'you' : ''}`} style={{ width: size, height: size }} aria-hidden><Icon size={size * 0.54} strokeWidth={1.9} /></span>;
}

const STATUS = {
  running: ['Running', 'live'], paused: ['Paused', 'warn'], done: ['Finished', 'plain'], stopped: ['Stopped', 'plain'],
  failed: ['Failed', 'bad'], interrupted: ['Interrupted', 'warn'],
};
export function Status({ run }) {
  const [label, tone] = run.question && run.status === 'running' ? ['Needs your answer', 'warn'] : STATUS[run.status] ?? [run.status, 'plain'];
  return <span className={`tag ${tone}`}>{tone === 'live' && <i className="pulse" />}{label}</span>;
}
export const Tag = ({ tone = 'plain', children }) => <span className={`tag ${tone}`}>{children}</span>;

export function useNames() {
  const { styles, brand, markets } = useMeta();
  return {
    style: (id) => styles.find((s) => s.id === id)?.name ?? id,
    product: (id) => (id === 'all' ? 'All products' : brand.products.find((p) => p.id === id)?.name ?? id),
    market: (id) => markets.find((m) => m.id === id)?.name ?? id,
  };
}

export function AdImage({ runId, ad, className = '' }) {
  if (ad.image === 'none') return null;
  if (ad.image === 'pending') return <div className={`ad-image skeleton ${className}`} role="img" aria-label="Image being made" />;
  const src = ad.image === 'ready' ? `/api/runs/${runId}/ads/${encodeURIComponent(ad.imageOf)}/image` : `/api/products/${ad.product}/image`;
  return <img className={`ad-image ${className}`} src={src} alt={ad.scene || ad.headline} loading="lazy" />;
}

export function Drawer({ title, subtitle, icon, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; if (!d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className="drawer" aria-label={title} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()}>
      <div className="drawer-inner">
        <header>
          {icon}
          <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          <button type="button" className="icon-button" aria-label="Close" onClick={() => ref.current.close()}><X size={18} /></button>
        </header>
        <div className="drawer-body">{children}</div>
      </div>
    </dialog>
  );
}

export const Notice = ({ tone = 'warn', children, action }) => <div className={`notice ${tone}`} role={tone === 'bad' ? 'alert' : 'status'}><span>{children}</span>{action}</div>;

export function Problem({ error, retry }) {
  return <div className="empty"><h2>Couldn’t load this page</h2><p>{error.message}</p>{retry && <Button onClick={retry}>Try again</Button>}</div>;
}
export const Loading = ({ rows = 4 }) => <div className="loading" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" />)}</div>;

export function Page({ title, actions, children, narrow }) {
  useEffect(() => { document.title = `${title} · Growth`; }, [title]);
  return <div className={`page ${narrow ? 'narrow' : ''}`}><header className="page-head"><h1>{title}</h1>{actions}</header>{children}</div>;
}
