// table/common.js: small helpers shared by the table page and the pop-out windows.
import { toast, announce } from '../ui.js';

/** Run a server call. Success says what happened; failure shows the server's own plain message and leaves the screen as it was. */
export function makeAct(store, say) {
  return async function act(fn, ok, onErr) {
    try {
      const r = await fn();
      if (ok) say(ok);
      if (store.st.conn !== 'live') store.reload().catch(() => {});
      return r === undefined ? true : r;
    } catch (e) {
      say(e && e.message ? e.message : 'Something went wrong. Try again.', 'error');
      if (onErr) onErr(e);
      return null;
    }
  };
}
export const sayer = (kind0) => (msg, kind = kind0 || 'info') => { toast(msg, kind); announce(msg); };

export const PANELS = { sheet: 'Character sheet', gm: 'GM controls', order: 'Turn order' };

/** Same-origin channel between the table and its pop-out windows. Nothing secret travels on it. */
export function channel(gameId) {
  if (typeof BroadcastChannel === 'undefined') return { post() {}, on() {}, close() {} };
  const c = new BroadcastChannel('lvtt-table-' + gameId);
  const subs = new Set();
  c.onmessage = (e) => subs.forEach((f) => f(e.data || {}));
  return { post: (m) => c.postMessage(m), on: (f) => { subs.add(f); return () => subs.delete(f); }, close: () => c.close() };
}

export const store_ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: layout just will not be remembered */ } },
};
