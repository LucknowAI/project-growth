import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

// --- Requests ---------------------------------------------------------------------------------

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}
export async function api(path, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError('Can’t reach the server. Check your connection.', 0);
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== '/login') window.dispatchEvent(new Event('signed-out'));
  if (!response.ok) throw new ApiError(data.error ?? 'Something went wrong. Try again.', response.status);
  return data;
}

export function useLoad(path) {
  const [state, setState] = useState({ data: null, error: null });
  const load = useCallback(() => {
    let current = true;
    setState((s) => ({ ...s, error: null }));
    api(path).then((data) => current && setState({ data, error: null }), (error) => current && setState((s) => ({ ...s, error })));
    return () => { current = false; };
  }, [path]);
  useEffect(load, [load]);
  return { ...state, reload: load };
}

export const isActive = (status) => status === 'running' || status === 'paused';

/** A campaign and its events. Asks for news every second while the campaign is active. */
export function useRun(id) {
  const [state, setState] = useState({ run: null, events: [], error: null, offline: false, skew: 0 });
  const kick = useRef(() => {});
  useEffect(() => {
    let timer;
    let gone = false;
    let last = 0;
    let busy = false;
    setState({ run: null, events: [], error: null, offline: false, skew: 0 });
    const poll = async () => {
      if (busy) return;
      busy = true;
      clearTimeout(timer);
      let again = true;
      try {
        const { run, events, now } = await api(`/runs/${id}?after=${last}`);
        if (gone) return;
        last = events.at(-1)?.seq ?? last;
        setState((s) => ({ run, events: events.length ? [...s.events, ...events] : s.events, error: null, offline: false, skew: now - Date.now() }));
        again = isActive(run.status);
      } catch (error) {
        if (gone) return;
        if (error.status === 404 || error.status === 401) { setState((s) => ({ ...s, error })); again = false; } else setState((s) => ({ ...s, offline: true, error: s.run ? null : error }));
      } finally {
        busy = false;
        if (again && !gone) timer = setTimeout(poll, 1000);
      }
    };
    kick.current = poll;
    poll();
    return () => { gone = true; clearTimeout(timer); };
  }, [id]);
  return { ...state, refresh: () => kick.current() };
}

// --- Routes -----------------------------------------------------------------------------------

const listen = (cb) => { window.addEventListener('popstate', cb); return () => window.removeEventListener('popstate', cb); };
export const usePath = () => useSyncExternalStore(listen, () => window.location.pathname);
export function go(path) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

// --- Formats ----------------------------------------------------------------------------------

const whole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
export const DASH = '–';
export const rupees = (n) => (n == null ? DASH : `₹${whole.format(n)}`);
export const count = (n) => (n == null ? DASH : whole.format(n));
export const times = (n, d = 1) => (n == null ? DASH : `${n.toFixed(d)}x`);
export const percent = (n, d = 0) => (n == null ? DASH : `${(n * 100).toFixed(d)}%`);
export const clock = (at) => new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export const dateTime = (at) => new Date(at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const duration = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`; };
