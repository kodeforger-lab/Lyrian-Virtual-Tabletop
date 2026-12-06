// staff/modtools.js (v0.4.0): Moderate › Mod tools. Six tools, one at a time (#/staff/modtools?tool=…), for Admins and Moderators.
import { html, ago, empty, api } from './common.js';
import { toast, confirmDialog } from '../ui.js';
import { snd } from '../sound.js';
import { icon, named } from '../symbols.js';
import { textDialog, restrictionText } from './modkit.js';

const TOOLS = [
  ['filter', 'Word filter', 'Catches words and phrases in public text before other players see them: table names and descriptions, and LFG posts. Table chat is never scanned.'],
  ['pictures', 'Picture check', 'Banners uploaded by brand-new accounts wait here for a quick look. Everyone sees the generic banner until you allow them.'],
  ['watch', 'Watchlist', 'Accounts with repeated reports, or whose restriction just ended. You hear about their next report straight away; nothing changes for the player.'],
  ['sweep', 'Public table sweep', 'Every public table at a glance, so problems are caught before anyone reports them. Listing only: never what happens at the table.'],
  ['appeals', 'Appeals', 'Restricted players can ask for a second look once per restriction. Someone other than the staff member who restricted them decides.'],
  ['spam', 'Spam guard', 'Limits on how fast anyone can post, invite or message, so floods stop on their own. Staff are never limited.'],
];
const ACTS = [['hold', 'Hold for a look'], ['hide', 'Refuse it'], ['flag', 'Only flag it']];
const enc = encodeURIComponent;
const run = async (S, fn, ok) => { try { await fn(); if (ok) { snd.confirm(); toast(ok); } await S.reload(); } catch (e) { snd.error(); toast(e.message, 'error'); } };

export function modtools(S) {
  const tool = TOOLS.some(([k]) => k === S.query().tool) ? S.query().tool : 'filter';
  let sum = {}, d = null, terms = [], newTerm = '', testText = '', testRes = null, looked = new Set(), onlyFlag = false, replies = {}, watchName = '';
  const loaders = {
    filter: async () => { d = await api.get('/api/staff/filter'); terms = d.terms.map((x) => ({ ...x })); },
    pictures: async () => { d = await api.get('/api/staff/pictures'); },
    watch: async () => { d = await api.get('/api/staff/watch'); },
    sweep: async () => { d = await api.get('/api/staff/sweep', { flagged: onlyFlag ? 1 : undefined }); },
    appeals: async () => { d = await api.get('/api/staff/appeals'); },
    spam: async () => { d = await api.get('/api/staff/spam'); },
  };
  const views = {
    filter: () => html`<div class="cx-mini">
      <div class="cx-box"><b>Watched words and phrases</b>
        ${terms.map((x, i) => html`<div class="row" data-key="t-${i}"><b class="grow">${x.t}</b><label class="f"><span class="sr">What happens to ${x.t}</span><select data-change="tact" data-i="${i}">${ACTS.map(([k, l]) => html`<option value="${k}" ${x.act === k ? 'selected' : ''}>${l}</option>`)}</select></label><span class="sub" style="width:64px">${x.hits || 0} hits</span><button type="button" class="ib sm danger" data-act="tdel" data-i="${i}" ${named(`Remove ${x.t}`)}>${icon('trash')}</button></div>`)}
        <form class="row" data-form="tadd"><label class="f grow" for="mt-new"><span class="sr">New word or phrase</span><input id="mt-new" maxlength="60" placeholder="Word or phrase" data-input="newterm" value="${newTerm}" data-testid="filter-new"></label><button type="submit" class="ib sm" ${named('Add to the list')}>${icon('plus')}</button></form>
        <div class="row"><button type="button" class="ib gold" data-act="tsave" data-testid="filter-save" ${named('Save the word list')}>${icon('save')}</button><span class="sub">Hold: kept out of public view until you allow it. Refuse: the player is asked to change it. Flag: shown, and listed here.</span></div></div>
      <div class="cx-box"><b>Try a name or post</b>
        <form class="f" data-form="ttest"><textarea rows="3" maxlength="500" data-input="ttext" placeholder="Paste a table name or an LFG post" data-testid="filter-test-text">${testText}</textarea><div class="row"><button type="submit" class="ib sm" ${named('Check it')}>${icon('reveal')}</button>${testRes ? html`<span style="color:${testRes.act ? 'var(--danger)' : 'var(--success)'}" data-testid="filter-test-result">${testRes.act ? `${{ hold: 'Held for a look', hide: 'Refused', flag: 'Flagged' }[testRes.act]}: ${testRes.terms.join(', ')}` : 'Nothing caught. It would go live.'}</span>` : ''}</div></form>
        <b>Held and flagged</b>
        ${d.held.map((h) => html`<div class="card" data-key="${h.id}"><div class="row"><span class="chip ${h.status === 'waiting' ? 'v' : ''}">${h.status === 'waiting' ? 'Held' : 'Flagged'}</span><span class="sub grow">${h.where} · ${h.by ? h.by.displayName : ''} · ${ago(h.at)}</span></div><div>${h.text}</div><div class="sub">Caught: ${h.terms}</div><div class="row"><button type="button" class="ib sm gold" data-act="hdo" data-id="${h.id}" data-d="allow" ${named('Allow it')}>${icon('check')}</button><button type="button" class="ib sm danger" data-act="hdo" data-id="${h.id}" data-d="remove" ${named(h.kind === 'lfg' ? 'Remove the post' : 'Ask the GM to change it')}>${icon('trash')}</button></div></div>`)}
        ${d.held.length ? '' : html`<div class="sub">Nothing held.</div>`}</div></div>`,
    pictures: () => html`<form class="row" data-form="psettings" style="flex-wrap:wrap"><label class="row" style="gap:6px"><input type="checkbox" name="on" ${d.settings.on ? 'checked' : ''} data-testid="pic-on">Hold banners from accounts younger than</label><label class="f"><span class="sr">Days</span><input type="number" name="days" min="1" max="60" value="${d.settings.days}" style="width:80px"></label><span>days</span><button type="submit" class="ib sm" ${named('Save the picture check')}>${icon('save')}</button></form>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">${d.pictures.map((p) => html`<div class="cx-pic" data-key="${p.id}"><div class="img ${p.status === 'waiting' && !looked.has(p.id) ? 'blur' : ''}" style="${p.url ? `background-image:url('${p.url}')` : ''}"></div>
        <div style="padding:8px 10px;display:flex;flex-direction:column;gap:4px"><b>${p.game ? p.game.name : 'Banner'}</b><span class="sub">${p.by ? p.by.displayName : ''}${p.accountAgeDays !== null ? ` · account ${p.accountAgeDays} days old` : ''} · ${ago(p.at)}</span><span class="chip ${p.status === 'waiting' ? 'v' : p.status === 'allowed' ? 'g' : 'b'}" style="align-self:flex-start">${{ waiting: 'Waiting', allowed: 'Allowed', removed: 'Removed' }[p.status] || p.status}</span>
        ${p.status === 'waiting' ? html`<div class="row"><button type="button" class="ib sm" data-act="plook" data-id="${p.id}" ${named(looked.has(p.id) ? 'Blur it again' : 'Look at it')}>${icon(looked.has(p.id) ? 'hide' : 'reveal')}</button><span class="grow"></span><button type="button" class="ib sm gold" data-act="pdo" data-id="${p.id}" data-d="allow" ${named('Allow it')}>${icon('check')}</button><button type="button" class="ib sm danger" data-act="pdo" data-id="${p.id}" data-d="remove" ${named('Remove it; the table shows a generic banner')}>${icon('trash')}</button></div>` : ''}</div></div>`)}</div>${d.pictures.length ? '' : empty('No pictures are waiting.')}`,
    watch: () => html`<form class="row" data-form="wthr" style="flex-wrap:wrap"><label class="f" for="w-n">Watch an account after this many reports in 30 days<input id="w-n" type="number" name="n" min="2" max="50" value="${d.threshold}" style="width:90px"></label><button type="submit" class="ib sm" ${named('Save')}>${icon('save')}</button><span class="sub">Accounts are also watched for 30 days after a restriction ends.</span></form>
      <div class="tablewrap"><table data-testid="watch-table"><tr><th>Account</th><th>Why</th><th>Reports, 30 days</th><th>Watch ends</th><th></th></tr>${d.items.map((w) => html`<tr data-key="${w.user.id}"><td><a href="#/staff/accounts?open=${w.user.id}">${w.user.displayName}</a></td><td>${w.why}</td><td>${w.reports30}</td><td class="sub">${new Date(w.until).toLocaleDateString([], { dateStyle: 'medium' })}</td><td><div class="row"><button type="button" class="ib sm" data-act="wext" data-id="${w.user.id}" ${named('Watch 30 days longer')}>${icon('later')}</button><button type="button" class="ib sm danger" data-act="wstop" data-id="${w.user.id}" ${named('Stop watching')}>${icon('close')}</button></div></td></tr>`)}</table></div>${d.items.length ? '' : empty('Nobody is being watched.')}
      <form class="row" data-form="wadd"><label class="f" for="w-add">Watch another account<input id="w-add" maxlength="40" placeholder="Display name" data-input="wname" value="${watchName}" data-testid="watch-name"></label><button type="submit" class="ib sm gold" ${named('Start watching')}>${icon('reveal')}</button></form>`,
    sweep: () => html`<label class="row" style="gap:6px"><input type="checkbox" data-change="onlyflag" ${onlyFlag ? 'checked' : ''}>Only tables with a flag</label>
      ${d.tables.map((t) => html`<div class="card" data-key="${t.id}" data-testid="sweep-${t.id}"><div class="row" style="flex-wrap:wrap"><b>${t.name}</b><span class="sub grow">GM ${t.gm.displayName} · ${t.seats} seats · ${t.session === 'on' ? 'session live' : 'in the lobby'}</span>${t.flags.map((f) => html`<span class="chip b">${f}</span>`)}</div><div class="sub">${t.description}</div>
        <div class="row"><button type="button" class="ib sm" data-act="snote" data-id="${t.id}" data-gm="${t.gm.displayName}" ${named(`Send ${t.gm.displayName} a note`)}>${icon('letter')}</button><button type="button" class="ib sm danger" data-act="sbanner" data-id="${t.id}" data-rm="${t.bannerRemoved ? '' : '1'}" ${named(t.bannerRemoved ? 'Restore the banner' : 'Remove the banner')}>${icon(t.bannerRemoved ? 'reset' : 'scenes')}</button><button type="button" class="ib sm ${t.delisted ? 'on' : 'danger'}" data-act="slist" data-id="${t.id}" data-name="${t.name}" data-on="${t.delisted ? '' : '1'}" ${named(t.delisted ? 'Put it back in public listings' : 'Take it out of public listings (friends only)')}>${icon('hide')}</button></div></div>`)}${d.tables.length ? '' : empty('No public tables match.')}`,
    appeals: () => html`${d.appeals.map((a) => html`<article class="cx-detail" data-key="${a.id}" data-testid="appeal-${a.id}"><div class="row" style="flex-wrap:wrap"><b>${a.user.displayName}</b><span class="chip ${a.stillRestricted ? 'b' : 'g'}">${a.stillRestricted ? restrictionText({ until: a.until }) : 'No longer restricted'}</span><span class="chip ${a.status === 'waiting' ? 'v' : ''}">${{ waiting: 'Waiting', lifted: 'Lifted', shortened: 'Shortened', kept: 'Kept' }[a.status]}</span><span class="grow"></span><span class="sub">restricted by ${a.restrictedBy ? a.restrictedBy.displayName : 'staff'} · appealed ${ago(a.at)}</span></div>
      <div class="sub">Reason given: ${a.reason || '(none)'}</div><div class="pre">${a.text}</div>
      ${a.status === 'waiting' ? (a.canDecide ? html`<label class="f" for="ap-${a.id}">Reply to ${a.user.displayName} (required)<textarea id="ap-${a.id}" rows="2" maxlength="1000" data-input="reply" data-id="${a.id}">${replies[a.id] || ''}</textarea></label><div class="row"><button type="button" class="ib sm gold" data-act="adec" data-id="${a.id}" data-d="lift" ${named('Lift the restriction')}>${icon('unlock')}</button><button type="button" class="ib sm" data-act="adec" data-id="${a.id}" data-d="shorten" ${named('Shorten it to 7 days from now')}>${icon('earlier')}</button><button type="button" class="ib sm danger" data-act="adec" data-id="${a.id}" data-d="keep" ${named('Keep the restriction')}>${icon('locked')}</button></div>` : html`<div class="note">You placed this restriction, so another staff member decides this appeal.</div>`) : html`<div class="sub">Reply: ${a.reply}${a.decidedBy ? ` · ${a.decidedBy.displayName}` : ''}</div>`}</article>`)}${d.appeals.length ? '' : empty('No appeals.')}`,
    spam: () => html`<form data-form="spam" style="display:flex;flex-direction:column;gap:10px"><div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(250px,1fr))">${d.kinds.map((k) => html`<div class="cx-box" data-key="${k.key}"><div class="row"><b class="grow">${k.name}</b><label class="row" style="gap:6px"><input type="checkbox" name="on-${k.key}" ${k.on ? 'checked' : ''}>On</label></div><label class="row" style="gap:6px">At most<input type="number" name="n-${k.key}" min="1" max="999" value="${k.n}" style="width:80px">${k.unit}</label><span class="sub">${k.help}</span><span class="sub" style="color:var(--info)">${k.hitsToday ? `${k.hitsToday} account${k.hitsToday === 1 ? '' : 's'} hit this today` : 'Nobody hit this today'}</span></div>`)}</div>
      <label class="row" style="gap:6px"><input type="checkbox" name="newHalf" ${d.newHalf ? 'checked' : ''}>Accounts younger than 24 hours get half these limits</label><div><button type="submit" class="ib gold" data-testid="spam-save" ${named('Save the spam guard')}>${icon('save')}</button></div></form>`,
  };
  return {
    async load() { sum = await api.get('/api/staff/modtools/summary'); await loaders[tool](); },
    view() {
      const blurb = TOOLS.find(([k]) => k === tool)[2];
      return html`<nav class="cx-tabs" aria-label="Moderation tools">${TOOLS.map(([k, l]) => html`<a href="#/staff/modtools?tool=${k}" data-testid="tool-${k}" ${k === tool ? html`aria-current="page"` : ''}>${l}${sum[k] ? html`<span class="chip v">${sum[k]}</span>` : ''}</a>`)}</nav>
        <div class="sub">${blurb}</div>${views[tool]()}`;
    },
    events: {
      click: {
        tdel(el) { terms.splice(+el.dataset.i, 1); S.update(); },
        tsave: () => run(S, () => api.put('/api/staff/filter', { terms: terms.map(({ t, act }) => ({ t, act })) }), 'Word list saved.'),
        hdo: (el) => run(S, () => api.post('/api/staff/held/' + enc(el.dataset.id), { decision: el.dataset.d }), el.dataset.d === 'allow' ? 'Allowed. It shows to everyone.' : 'Done. The author is told.'),
        plook(el) { const id = el.dataset.id; if (looked.has(id)) looked.delete(id); else looked.add(id); S.update(); },
        pdo: (el) => run(S, () => api.post('/api/staff/pictures/' + enc(el.dataset.id), { decision: el.dataset.d }), el.dataset.d === 'allow' ? 'Allowed. The banner is live.' : 'Removed. The table shows a generic banner.'),
        wext: (el) => run(S, () => api.post(`/api/staff/watch/${enc(el.dataset.id)}/extend`, {}), 'Watching 30 days longer.'),
        wstop: (el) => run(S, () => api.del('/api/staff/watch/' + enc(el.dataset.id)), 'No longer watched.'),
        async snote(el) { const t = await textDialog({ title: `A note to ${el.dataset.gm}`, label: 'It arrives in their notifications from LyrianVTT staff.', yes: 'Send the note', testid: 'gm-note' }); if (t) run(S, () => api.post(`/api/staff/sweep/${enc(el.dataset.id)}/note`, { text: t }), 'Note sent.'); },
        async sbanner(el) { const rm = !!el.dataset.rm; if (!rm || await confirmDialog({ title: 'Remove this banner?', text: 'The table shows a generic banner until the GM picks another.', yes: 'Remove banner', no: 'Cancel', danger: true })) run(S, () => api.post(`/api/staff/games/${enc(el.dataset.id)}/banner`, { removed: rm }), rm ? 'Banner removed.' : 'Banner restored.'); },
        async slist(el) { const on = !!el.dataset.on; if (!on || await confirmDialog({ title: `Take ${el.dataset.name} out of public listings?`, text: 'It becomes friends only. Everyone already seated stays, and the GM is told.', yes: 'Take it out', no: 'Cancel', danger: true })) run(S, () => api.post(`/api/staff/sweep/${enc(el.dataset.id)}/delist`, { delisted: on }), on ? 'Taken out of public listings.' : 'Back in public listings.'); },
        adec(el) { const reply = (replies[el.dataset.id] || '').trim(); if (reply.length < 3) { toast('Write a reply to the player first.', 'error'); return; } run(S, () => api.post('/api/staff/appeals/' + enc(el.dataset.id), { decision: el.dataset.d, reply, ...(el.dataset.d === 'shorten' ? { days: 7 } : {}) }), 'Decided. The player is told.'); },
      },
      change: { tact(el) { terms[+el.dataset.i].act = el.value; }, onlyflag(el) { onlyFlag = el.checked; S.reload(); } },
      input: { newterm(el) { newTerm = el.value; }, ttext(el) { testText = el.value; }, wname(el) { watchName = el.value; }, reply(el) { replies[el.dataset.id] = el.value; } },
      submit: {
        tadd() { const t = newTerm.trim().toLowerCase(); if (t.length < 2 || terms.some((x) => x.t === t)) return; terms.push({ t, act: 'hold', hits: 0 }); newTerm = ''; S.update(); },
        async ttest() { try { testRes = await api.post('/api/staff/filter/test', { text: testText }); } catch (e) { toast(e.message, 'error'); } S.update(); },
        psettings(f) { const fd = new FormData(f); run(S, () => api.put('/api/staff/pictures/settings', { on: fd.get('on') === 'on', days: Number(fd.get('days')) || 7 }), 'Picture check saved.'); },
        wthr(f) { run(S, () => api.put('/api/staff/watch/threshold', { n: Number(new FormData(f).get('n')) }), 'Saved.'); },
        wadd() { const n = watchName.trim(); if (!n) return; watchName = ''; run(S, () => api.post('/api/staff/watch', { name: n }), `Watching ${n}.`); },
        spam(f) { const fd = new FormData(f); const limits = {}; for (const k of d.kinds) limits[k.key] = { on: fd.get('on-' + k.key) === 'on', n: Number(fd.get('n-' + k.key)) || k.n }; run(S, () => api.put('/api/staff/spam', { newHalf: fd.get('newHalf') === 'on', limits }), 'Spam guard saved.'); },
      },
    },
  };
}
