// table/chatview.js: the chat log markup. Every piece of text from the server is escaped by the html template.
import { html } from '../ui.js';

import { icon, named } from '../symbols.js';
// One formatter, made once: it gives the same text as d.toLocaleTimeString([], {...}) but is about 20 times quicker, and the log
// formats every line's time each time it is drawn (1,200 lines at a long session).
const CLOCK = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit' });
const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : CLOCK.format(d); };
export const TABS = [['all', 'All'], ['roll', 'Rolls'], ['talk', 'Talk'], ['wh', 'Whispers']];
const TAB_OF = { roll: 'roll', talk: 'talk', whisper: 'wh', wh: 'wh', ping: 'wh' };
export const inTab = (m, tab) => tab === 'all' || TAB_OF[m.kind] === tab;

export function msgHtml(m, o) {
  const t = when(m.at), nm = (m.from && m.from.name) || 'Someone', gm = m.from && m.from.gm;
  const k = m.kind === 'wh' ? 'whisper' : m.kind === 'sys' ? 'system' : m.kind;
  const head = html`<span class="mt">${t}</span>`;
  if (k === 'talk') return html`<li class="m talk" data-key="m-${m.id}">${head}<b class="mn ${gm ? 'gm' : ''}">${nm}${gm ? html` <span class="chip">GM</span>` : ''}</b> <span class="mx">${m.text}</span></li>`;
  if (k === 'whisper') {
    const to = m.toName || (m.to && (m.to.name || m.to.displayName)) || 'someone', mine = o.userId && m.from && m.from.id === o.userId;
    return html`<li class="m whisper" data-key="m-${m.id}">${head}<b class="mn">${nm} to ${to}</b> <span class="mx">${m.text}</span>${mine ? '' : html` <button type="button" class="ib sm" data-act="reply" data-n="${nm}" ${named("Reply")}>${icon("reply")}</button>`}</li>`;
  }
  if (k === 'roll') {
    const total = m.roll && m.roll.total;
    return html`<li class="m roll ${m.hidden ? 'hid' : ''}" data-key="m-${m.id}">${head}${m.hidden ? html`<span class="mx">Hidden roll${m.roll && m.roll.label ? ' (' + m.roll.label + ')' : ''}: <b>${total}</b>.</span> ${o.gm ? html`<button type="button" class="ib sm" data-act="reveal" data-id="${m.id}" ${named("Reveal")}>${icon("reveal")}</button>` : ''}` : html`<span class="mx">${m.text}</span>${total !== undefined ? html` <b class="tot" aria-hidden="true">${total}</b>` : ''}`}</li>`;
  }
  if (k === 'loot') {
    const items = (m.loot && m.loot.items) || [];
    return html`<li class="m loot" data-key="m-${m.id}">${head}<b class="mn">Loot</b><ul class="lootl">${items.map((it, i) => html`<li data-key="l-${m.id}-${i}"><span>${it.name}${it.burden ? ' (burden ' + it.burden + ')' : ''}</span>${it.takenBy ? html`<span class="sub">taken by ${it.takenBy.name}</span>${o.gm ? html`<button type="button" class="ib sm" data-act="untake" data-id="${m.id}" data-i="${i}" ${named("Undo")}>${icon("undo")}</button>` : ''}` : (o.canTake ? html`<button type="button" class="ib sm gold" data-act="take" data-id="${m.id}" data-i="${i}" ${named("Take")}>${icon("claim")}</button>` : html`<span class="sub">available</span>`)}</li>`)}</ul></li>`;
  }
  if (k === 'ping') return html`<li class="m ping" data-key="m-${m.id}">${head}<span class="mx">${m.text}</span></li>`;
  // v0.5.0: an item a player showed the party from a container. The first to claim it takes it; the server decides who was first.
  if (m.propLoot && !o.gm) return html`<li class="m sys" data-key="m-${m.id}">${head}<span class="mx">${m.text}</span> <button type="button" class="ib sm gold" data-act="propclaim" data-p="${m.propLoot.propId}" data-k="${m.propLoot.key}" data-testid="chat-claim" ${named(`Claim ${m.propLoot.name}`)}>${icon('claim')}</button></li>`;
  return html`<li class="m sys" data-key="m-${m.id}">${head}<span class="mx">${m.text}</span></li>`;
}
