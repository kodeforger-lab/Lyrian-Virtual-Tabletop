// Browser stand-in for server/lib/util.js (the parts the shared character module uses).
export const newId = (prefix, bytes = 6) => `${prefix}_${[...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
export const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());
export const parseJson = (s, fallback = null) => { if (s == null) return fallback; try { return JSON.parse(s); } catch { return fallback; } };
export const jstr = (o) => JSON.stringify(o);
export const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
