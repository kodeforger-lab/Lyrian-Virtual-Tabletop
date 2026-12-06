// staff/common.js: small shared pieces for the staff tabs.
import { html, raw, esc, ago, empty } from '../ui.js';
import { api } from '../api.js';
import { isAdmin } from '../state.js';

export const fld = (label, id, control, hint = '') => html`<label class="f" for="${id}">${label}${control}${hint ? html`<span class="sub">${hint}</span>` : ''}</label>`;
export const stChip = (s) => html`<span class="chip ${s === 'Resolved' || s === 'Published' || s === 'accept' ? 'g' : s === 'In progress' || s === 'Draft' ? 't' : s === 'Received' || s === 'Retired' ? '' : ''}">${s}</span>`;
export const adminOnly = () => (isAdmin() ? '' : html`<div class="note">Some tools are only for Admins.</div>`);
export const when = (t) => (t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
/** local datetime-local value <-> ISO */
export const toLocalInput = (iso) => { if (!iso) return ''; const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : '');
export const attr = (s) => raw(s);
export const needsAdmin = (e) => e && (e.status === 403 || e.code === 'needs_admin');
export { html, raw, esc, ago, empty, api, isAdmin };
