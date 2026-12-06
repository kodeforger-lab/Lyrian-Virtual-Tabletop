// staff/publish.js: banner, icons and links (+ footer), content, roll-outs, history, connections. Admin tools.
import { html, raw, ago, empty, api, fld, adminOnly, when, toLocalInput, fromLocalInput, stChip } from './common.js';
import { toast, confirmDialog } from '../ui.js';
import { isAdmin } from '../state.js';
import { soft, unavailable } from '../components.js';
import { buildIcon, iconSrc, SHAPES, ICOL } from '../iconart.js';
import { footerHtml } from '../footer.js';
import { refreshAll } from '../session.js';
import { snd } from '../sound.js';

import { icon, named, fileBtn } from '../symbols.js';
const run = async (S, fn, ok) => { try { await fn(); if (ok) { snd.confirm(); toast(ok); } await S.reload(); } catch (e) { snd.error(); toast(e.message, 'error'); } };
const SYMS = ['star', 'sword', 'book', 'scroll', 'dice', 'flame', 'tower', 'key', 'heart'];

export function banner(S) {
  let b = null;
  return {
    async load() { b = (await api.get('/api/banner/admin')).banner; },
    view() {
      const x = b || { text: '', link: '', tone: 'info', start: '', end: '' }, adm = isAdmin();
      return html`${adm ? '' : adminOnly()}<div class="sub">One announcement bar across the whole site. Everyone sees it once and can dismiss it. Publishing again shows it to people who dismissed it.</div>
        ${b ? html`<div class="row"><span class="chip ${b.state === 'showing' ? 'g' : ''}" data-testid="banner-state">${b.state === 'showing' ? 'Showing now' : b.state === 'scheduled' ? 'Scheduled' : b.state === 'expired' ? 'Expired' : 'Off'}</span></div>` : html`<div class="sub">No banner is set.</div>`}
        <form class="card" data-form="banner" data-testid="form-banner">${fld('Text', 'bn-t', html`<textarea id="bn-t" name="text" rows="2" maxlength="300" required ${adm ? '' : 'disabled'}>${x.text}</textarea>`)}
        <div class="row">${fld('Link (optional)', 'bn-l', html`<input id="bn-l" name="link" value="${x.link || ''}" placeholder="https://… or #/games" ${adm ? '' : 'disabled'}>`)}${fld('Kind', 'bn-k', html`<select id="bn-k" name="tone" ${adm ? '' : 'disabled'}>${[['info', 'Information'], ['event', 'Event'], ['maint', 'Maintenance']].map(([k, l]) => html`<option value="${k}" ${x.tone === k ? 'selected' : ''}>${l}</option>`)}</select>`)}</div>
        <div class="row">${fld('Starts (optional)', 'bn-s', html`<input type="datetime-local" id="bn-s" name="start" value="${toLocalInput(x.start)}" ${adm ? '' : 'disabled'}>`)}${fld('Ends (optional)', 'bn-e', html`<input type="datetime-local" id="bn-e" name="end" value="${toLocalInput(x.end)}" ${adm ? '' : 'disabled'}>`)}</div>
        ${adm ? html`<div class="row"><button type="submit" class="ib gold" ${named("Publish banner")}>${icon("publish")}</button>${b ? html`<button type="button" class="ib danger" data-act="bnoff" ${named("Take it down")}>${icon("trash")}</button>` : ''}</div>` : ''}</form>`;
    },
    events: {
      click: { async bnoff() { if (await confirmDialog({ title: 'Take the banner down?', text: 'It disappears for everyone right away. This is recorded in the audit log.', yes: 'Take it down', no: 'Keep it', danger: true })) run(S, async () => { await api.del('/api/banner'); await refreshAll(); }, 'Banner taken down. Recorded in the audit log.'); } },
      submit: { banner(f) { const d = new FormData(f); const body = { text: String(d.get('text')).trim(), tone: d.get('tone') }; const l = String(d.get('link') || '').trim(); if (l) body.link = l; const s = fromLocalInput(d.get('start')), e = fromLocalInput(d.get('end')); if (s) body.start = s; if (e) body.end = e; run(S, async () => { await api.put('/api/banner', body); await refreshAll(); }, 'Published. Recorded in the audit log.'); } },
    },
  };
}

export function icons(S) {
  let icons = [], links = [], draft = { name: '', shape: 'shield', color: 'gold', sym: 'star' }, ed = null, fdraft = null, fmsg = '';
  const lk = () => ed || { id: '', label: '', type: 'web', url: '', icon: '', style: '', newTab: true };
  return {
    async load() {
      [icons, links] = await Promise.all([api.get('/api/icons').then((r) => r.icons || []), api.get('/api/links').then((r) => r.links || [])]);
      const f = await soft(api.get('/api/footer/draft')); fdraft = f ? f.draft || f.footer || null : null;
    },
    view() {
      const adm = isAdmin(), l = lk();
      const F = fdraft || (S.site() || {}).footer || {};
      return html`${adm ? '' : adminOnly()}
        <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))">
        <div class="card"><h3>Icon maker</h3><div class="row"><img src="${buildIcon(draft.shape, draft.color, draft.sym)}" alt="Preview of the icon" width="64" height="64"></div>
          ${fld('Name', 'ic-n', html`<input id="ic-n" data-input="icn" value="${draft.name}" maxlength="40">`)}
          <div class="row">${fld('Shape', 'ic-s', html`<select id="ic-s" data-change="ics">${SHAPES.map((s) => html`<option ${draft.shape === s ? 'selected' : ''}>${s}</option>`)}</select>`)}${fld('Colour', 'ic-c', html`<select id="ic-c" data-change="icc">${Object.keys(ICOL).map((s) => html`<option ${draft.color === s ? 'selected' : ''}>${s}</option>`)}</select>`)}${fld('Symbol', 'ic-y', html`<select id="ic-y" data-change="icy">${SYMS.map((s) => html`<option ${draft.sym === s ? 'selected' : ''}>${s}</option>`)}</select>`)}</div>
          ${adm ? html`<div class="row"><button type="button" class="ib gold sm" data-act="icsave" ${named("Save icon")}>${icon("save")}</button>${fileBtn('ic-up', 'Upload an icon picture', { cls: 'pill sm', data: 'data-change="icup"', accept: 'image/png,image/jpeg,image/webp,image/gif' })}</div><div class="sub">Uploaded icons are PNG, JPEG, WebP or GIF up to 512 KB. SVG is not accepted.</div>` : ''}
          <div class="row" role="list">${icons.map((i) => html`<span role="listitem" class="chip" data-key="${i.id}"><img src="${iconSrc(i)}" alt="" width="18" height="18"> ${i.name}${adm ? html` <button type="button" class="ib sm" data-act="icdel" data-id="${i.id}" aria-label="Delete icon ${i.name}" data-tip="Delete icon ${i.name}">${icon("close")}</button>` : ''}</span>`)}</div></div>
        <div class="card"><h3>${l.id ? 'Edit link' : 'Link maker'}</h3><form data-form="link" class="f">${fld('Label', 'lk-l', html`<input id="lk-l" name="label" required maxlength="40" value="${l.label}">`)}
          <div class="row">${fld('Kind', 'lk-t', html`<select id="lk-t" name="type"><option value="web" ${l.type === 'web' ? 'selected' : ''}>Web address</option><option value="page" ${l.type === 'page' ? 'selected' : ''}>Page on this site</option></select>`)}${fld('Address', 'lk-u', html`<input id="lk-u" name="url" required value="${l.url}" placeholder="https://… or #/games">`)}</div>
          <div class="row">${fld('Icon', 'lk-i', html`<select id="lk-i" name="icon"><option value="">None</option>${icons.map((i) => html`<option value="${i.id}" ${(l.icon && (l.icon.id || l.icon)) === i.id ? 'selected' : ''}>${i.name}</option>`)}</select>`)}${fld('Style', 'lk-s', html`<select id="lk-s" name="style"><option value="">Plain</option><option value="gold" ${l.style === 'gold' ? 'selected' : ''}>Gold button</option></select>`)}</div>
          <label class="opt" for="lk-n"><input type="checkbox" id="lk-n" name="newTab" ${l.newTab ? 'checked' : ''}><span>Open in a new tab</span></label>
          ${adm ? html`<div class="row"><button type="submit" class="ib gold sm" ${named(l.id ? 'Save link' : 'Add link')}>${icon(l.id ? 'save' : 'plus')}</button>${l.id ? html`<button type="button" class="ib sm" data-act="lkcancel" ${named("Cancel")}>${icon("close")}</button>` : ''}</div>` : ''}</form>
          <div class="sub">Use a saved link anywhere as @${'{id}'}; the id is shown beside each link.</div>
          ${links.map((x) => html`<div class="row" data-key="${x.id}"><span class="grow"><b>${x.label}</b> <span class="sub">@${x.id} · ${x.url}</span></span>${adm ? html`<button type="button" class="ib sm" data-act="lkedit" data-id="${x.id}" ${named("Edit")}>${icon("edit")}</button><button type="button" class="ib sm danger" data-act="lkdel" data-id="${x.id}" data-name="${x.label}" ${named("Delete")}>${icon("trash")}</button>` : ''}</div>`)}${links.length ? '' : html`<div class="sub">No saved links yet.</div>`}</div></div>
        <div class="card" data-testid="footer-editor"><h3>Footer</h3><div class="sub">Each column line is "Label | link". The link can be #/page, https://… or @linkId.</div>
          <form data-form="footer" class="f"><div class="row">${[['org', 'Name'], ['tag', 'Tagline']].map(([k, l2]) => fld(l2, 'ft-' + k, html`<input id="ft-${k}" name="${k}" value="${F[k] || ''}" maxlength="120">`))}</div>${fld('About', 'ft-about', html`<textarea id="ft-about" name="about" rows="2">${F.about || ''}</textarea>`)}
          <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))">${[0, 1, 2].map((i) => { const c = (F.cols || [])[i] || { h: '', items: '' }; return html`<div>${fld('Column ' + (i + 1) + ' heading', 'ft-h' + i, html`<input id="ft-h${i}" name="h${i}" value="${c.h}">`)}${fld('Lines', 'ft-i' + i, html`<textarea id="ft-i${i}" name="i${i}" rows="4">${c.items}</textarea>`)}</div>`; })}</div>
          <div class="row">${fld('Contact heading', 'ft-ch', html`<input id="ft-ch" name="contactH" value="${F.contactH || ''}">`)}${fld('Copyright line', 'ft-copy', html`<input id="ft-copy" name="copy" value="${F.copy || ''}">`)}</div>${fld('Contact lines', 'ft-c', html`<textarea id="ft-c" name="contact" rows="2">${F.contact || ''}</textarea>`)}${fld('Legal lines', 'ft-lg', html`<textarea id="ft-lg" name="legal" rows="2">${F.legal || ''}</textarea>`)}${fld('Note', 'ft-note', html`<input id="ft-note" name="note" value="${F.note || ''}">`)}
          ${adm ? html`<div class="row"><button type="submit" class="ib sm" ${named("Save footer draft")}>${icon("save")}</button><button type="button" class="ib gold sm" data-act="ftpub" ${named("Publish footer")}>${icon("publish")}</button><button type="button" class="ib sm" data-act="ftdiscard" ${named("Discard footer draft")}>${icon("trash")}</button><span class="sub" role="status">${fmsg}</span></div>` : ''}</form>
          <h4>Preview</h4><div class="preview-box">${footerHtml(F)}</div></div>`;
    },
    events: {
      click: {
        icsave() { if (!draft.name.trim()) { toast('Give the icon a name first.', 'error'); return; } run(S, () => api.post('/api/icons', { name: draft.name.trim(), kind: 'built', spec: { shape: draft.shape, color: draft.color, sym: draft.sym } }), 'Icon saved.'); },
        async icdel(el) { if (await confirmDialog({ title: 'Delete this icon?', text: 'Links that use it show no icon.', yes: 'Delete icon', no: 'Keep icon', danger: true })) run(S, () => api.del('/api/icons/' + encodeURIComponent(el.dataset.id)), 'Icon deleted.'); },
        lkedit(el) { ed = links.find((x) => x.id === el.dataset.id); S.update(); }, lkcancel() { ed = null; S.update(); },
        async lkdel(el) { if (await confirmDialog({ title: `Delete the link "${el.dataset.name}"?`, text: 'Places that use it stop showing it.', yes: 'Delete link', no: 'Keep link', danger: true })) run(S, () => api.del('/api/links/' + encodeURIComponent(el.dataset.id)), 'Link deleted.'); },
        ftpub: () => run(S, async () => { await api.post('/api/footer/publish', {}); await refreshAll(); }, 'Published. Recorded in the audit log.'),
        async ftdiscard() { if (await confirmDialog({ title: 'Discard the footer draft?', text: 'The live footer stays as it is. Your changes to the draft are lost.', yes: 'Discard draft', no: 'Keep editing', danger: true })) run(S, () => api.del('/api/footer/draft'), 'Draft discarded.'); },
      },
      input: { icn(el) { draft.name = el.value; } },
      change: {
        ics(el) { draft.shape = el.value; S.update(); }, icc(el) { draft.color = el.value; S.update(); }, icy(el) { draft.sym = el.value; S.update(); },
        async icup(el) { const f = el.files[0]; el.value = ''; if (!f) return; if (f.size > 512 * 1024) { toast('That picture is over 512 KB.', 'error'); return; } try { const a = await api.upload('icon', f); await api.post('/api/icons', { name: draft.name.trim() || f.name.replace(/\.[^.]+$/, ''), kind: 'upload', assetId: a.asset.id }); snd.confirm(); toast('Icon saved.'); S.reload(); } catch (e) { toast(e.message, 'error'); } },
      },
      submit: {
        link(f) { const d = new FormData(f); const body = { label: String(d.get('label')).trim(), type: d.get('type'), url: String(d.get('url')).trim(), style: d.get('style') || '', newTab: d.get('newTab') === 'on' }; if (d.get('icon')) body.icon = d.get('icon'); const id = ed && ed.id; ed = null; run(S, () => (id ? api.put('/api/links/' + encodeURIComponent(id), body) : api.post('/api/links', body)), 'Link saved.'); },
        footer(f) { const d = new FormData(f); const g = (k) => String(d.get(k) || ''); const body = { org: g('org'), tag: g('tag'), about: g('about'), cols: [0, 1, 2].map((i) => ({ h: g('h' + i), items: g('i' + i) })), contactH: g('contactH'), contact: g('contact'), legal: g('legal'), copy: g('copy'), note: g('note') }; run(S, async () => { await api.put('/api/footer/draft', { footer: body }); fmsg = 'Draft saved.'; }, 'Draft saved.'); },
      },
    },
  };
}

export function content(S) {
  let list = null, ed = null;
  return {
    async load() { const r = await soft(api.get('/api/staff/content')); list = r ? r.items || r.content || [] : null; },
    view() {
      const adm = isAdmin();
      return html`${adm ? '' : adminOnly()}<div class="sub">Records the site and the table use: abilities, scenery, rules, monsters and lore. Retired records stop appearing; sheets that use them keep working.</div>
        ${list === null ? unavailable('Content records') : html`${adm ? html`<form class="card" data-form="content">${ed ? html`<h3>Edit ${ed.name}</h3>` : html`<h3>New record</h3>`}<div class="row">${fld('Kind', 'ct-k', html`<select id="ct-k" name="kind">${['Ability', 'Scenery', 'Rule', 'Monster', 'Lore', 'Exposition'].map((k) => html`<option ${ed && ed.kind === k ? 'selected' : ''}>${k}</option>`)}</select>`)}${fld('Name', 'ct-n', html`<input id="ct-n" name="name" required maxlength="80" value="${ed ? ed.name : ''}">`)}</div>${fld('Text', 'ct-t', html`<textarea id="ct-t" name="text" rows="4">${ed ? ed.text || '' : ''}</textarea>`)}<div class="row"><button type="submit" class="ib gold sm" ${named("Save as draft")}>${icon("save")}</button>${ed ? html`<button type="button" class="ib sm" data-act="ctcancel" ${named("Cancel")}>${icon("close")}</button>` : ''}</div></form>` : ''}
        <div class="tablewrap"><table><tr><th>Name</th><th>Kind</th><th>Status</th><th>Actions</th></tr>${list.map((c) => html`<tr data-key="${c.id}"><td>${c.name}</td><td>${c.kind}</td><td>${stChip(c.status)}</td><td>${adm ? html`<div class="row"><button type="button" class="ib sm" data-act="ctedit" data-id="${c.id}" ${named("Edit")}>${icon("edit")}</button>${c.status !== 'Published' ? html`<button type="button" class="ib sm gold" data-act="ctdo" data-id="${c.id}" data-d="publish" ${named("Publish")}>${icon("publish")}</button>` : ''}${c.status === 'Published' ? html`<button type="button" class="ib sm danger" data-act="ctret" data-id="${c.id}" data-name="${c.name}" ${named("Retire")}>${icon("retire")}</button>` : ''}${c.status === 'Retired' ? html`<button type="button" class="ib sm" data-act="ctdo" data-id="${c.id}" data-d="restore" ${named("Restore")}>${icon("reset")}</button>` : ''}</div>` : ''}</td></tr>`)}</table></div>${list.length ? '' : empty('No records yet.')}`}`;
    },
    events: {
      click: {
        ctedit(el) { ed = list.find((c) => String(c.id) === el.dataset.id); S.update(); }, ctcancel() { ed = null; S.update(); },
        ctdo: (el) => run(S, () => api.post(`/api/staff/content/${encodeURIComponent(el.dataset.id)}/${el.dataset.d}`, {}), 'Saved. Recorded in the audit log.'),
        async ctret(el) { if (await confirmDialog({ title: `Retire ${el.dataset.name}?`, text: 'It stops appearing in the compendium. Sheets that use it keep working. You can restore it.', yes: 'Retire', no: 'Cancel', danger: true })) run(S, () => api.post(`/api/staff/content/${encodeURIComponent(el.dataset.id)}/retire`, {}), 'Retired. Recorded in the audit log.'); },
      },
      submit: { content(f) { const d = new FormData(f); const body = { kind: d.get('kind'), name: String(d.get('name')).trim(), text: String(d.get('text')) }; const id = ed && ed.id; ed = null; run(S, () => (id ? api.put('/api/staff/content/' + encodeURIComponent(id), body) : api.post('/api/staff/content', body)), 'Saved as a draft.'); } },
    },
  };
}

export function rollouts(S) {
  let list = null;
  const OUT = { cleared: 'Cleared', roll_out_shown: 'Roll-out shown', decision_needed: 'Decision needed', kept: 'Kept', retired: 'Retired' };
  return {
    async load() { const r = await soft(api.get('/api/staff/rollouts')); list = r ? r.rollouts || [] : null; },
    view() {
      const adm = isAdmin();
      return html`${adm ? '' : adminOnly()}<div class="sub">A roll-out brings official text into staff records. Edits that match the previous roll-out are replaced; edits that differ are kept and sent here for a decision.</div>
        ${list === null ? unavailable('Roll-outs') : html`${adm ? html`<div class="row"><button type="button" class="ib gold" data-act="runro" ${named("Run a roll-out")}>${icon("play")}</button></div>` : ''}
        ${list.map((r) => html`<article class="card" data-key="${r.id}"><div class="row"><b>${r.record}</b><span class="chip ${r.outcome === 'decision_needed' ? 'b' : ''}">${OUT[r.outcome] || r.outcome}</span></div><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr))"><div><div class="sub">Staff text</div><div class="pre">${r.staffText}</div></div><div><div class="sub">Official text</div><div class="pre">${r.officialText}</div></div></div>${adm && r.outcome === 'decision_needed' ? html`<div class="row"><button type="button" class="pill sm gold" data-act="rodec" data-id="${r.id}" data-d="clear">Use the official text</button><button type="button" class="pill sm" data-act="rodec" data-id="${r.id}" data-d="keep">Keep our edit</button></div>` : ''}</article>`)}${list.length ? '' : empty('Nothing has been rolled out yet.')}`}`;
    },
    events: { click: { async runro() { if (await confirmDialog({ title: 'Run the roll-out?', text: 'The official text replaces edits that match the previous roll-out. Edits that differ are kept and sent to you for a decision.', yes: 'Run roll-out', no: 'Not yet' })) run(S, () => api.post('/api/staff/rollouts/run', {}), 'Roll-out finished. Recorded in the audit log.'); }, rodec: (el) => run(S, () => api.post(`/api/staff/rollouts/${encodeURIComponent(el.dataset.id)}/decide`, { decision: el.dataset.d }), 'Saved. Recorded in the audit log.') } },
  };
}

export function history(S) {
  let pages = [], key = '', versions = [], sched = [];
  return {
    async load() {
      pages = (await api.get('/api/pages')).pages || []; key = key || (pages[0] && pages[0].key) || '';
      const [h, s] = await Promise.all([key ? api.get('/api/pages/' + encodeURIComponent(key) + '/history') : { versions: [] }, soft(api.get('/api/publish-schedule'))]);
      versions = h.versions || []; sched = s ? s.items || [] : [];
    },
    view() {
      const adm = isAdmin();
      return html`${adm ? '' : adminOnly()}<label class="f" for="hp">Page<select id="hp" data-change="hpage">${pages.map((p) => html`<option value="${p.key}" ${p.key === key ? 'selected' : ''}>${p.title || p.key}</option>`)}</select></label>
        <div class="tablewrap"><table><tr><th>Version</th><th>Published</th><th>By</th>${adm ? html`<th></th>` : ''}</tr>${versions.map((v) => html`<tr><td>${v.version}</td><td class="sub">${when(v.at)}</td><td>${v.by ? v.by.name + ' (' + v.by.level + ')' : 'System'}</td>${adm ? html`<td><button type="button" class="ib sm" data-act="restore" data-v="${v.version}" ${named("Load into the draft")}>${icon("reset")}</button></td>` : ''}</tr>`)}</table></div>${versions.length ? '' : empty('Nothing has been published for this page yet.')}
        <h3>Scheduled publishing</h3>${sched.map((s) => html`<div class="row"><span class="grow"><b>${s.key}</b> <span class="sub">${when(s.at)}${s.by ? ' by ' + (s.by.name || s.by) : ''}</span></span>${adm ? html`<button type="button" class="ib sm danger" data-act="unsched" data-id="${s.id}" ${named("Cancel")}>${icon("close")}</button>` : ''}</div>`)}${sched.length ? '' : html`<div class="sub">Nothing is scheduled.</div>`}<div class="sub">Loading a version puts it into the draft. Review it in the Web editor, then publish.</div>`;
    },
    events: { change: { hpage(el) { key = el.value; S.reload(); } }, click: { restore: (el) => run(S, async () => { await api.post(`/api/pages/${encodeURIComponent(key)}/history/${el.dataset.v}/restore`, {}); S.go('editor?page=' + key); }, 'Loaded into the draft. Review it in the Web editor.'), unsched: (el) => run(S, () => api.del('/api/publish-schedule/' + encodeURIComponent(el.dataset.id)), 'Schedule cancelled.') } },
  };
}

const STEPS = { starting: 'Starting', lists: 'Getting the lists', records: 'Getting the records', 'mod files': 'Getting the modifier files', building: 'Building the clean copy', verifying: 'Checking the copy', switching: 'Switching over', done: 'Done', failed: 'Stopped' };
const TEXTS = { rulebook: 'Rulebook', settings_guide: 'Settings guide', patch_notes: 'Patch notes' };
const countLine = (n, word, names) => `${n} ${word}${names && names.length ? ' (' + names.slice(0, 6).join(', ') + (n > 6 ? ', and more' : '') + ')' : ''}`;

export function connections(S) {
  let d = null, o = null, timer = null, gone = false;
  const running = () => !!(o && o.job && o.job.state === 'running');
  // While a roll-in runs, ask the app (never the feed) how far it has got. Stops when the job ends or the page is left.
  const poll = () => {
    if (timer || gone || !running()) return;
    timer = setTimeout(async () => {
      timer = null; if (gone) return;
      try { o = await api.get('/api/staff/official'); } catch { /* keep what is on screen */ }
      if (gone) return;
      if (running()) { S.update(); poll(); } else await S.reload();
    }, 1200);
  };
  const checkLine = (c, inUse) => {
    if (!c) return 'Not checked yet.';
    if (c.result === 'error') return `The last check (${when(c.checkedAt)}) did not work: ${c.message}`;
    if (c.result === 'up_to_date') return `You have the latest version (${c.latest}). Checked ${when(c.checkedAt)}.`;
    if (c.result === 'older') return `The feed reports ${c.latest}, which is older than the ${inUse} in use. Nothing to roll in. Checked ${when(c.checkedAt)}.`;
    return `Version ${c.latest} is available. Checked ${when(c.checkedAt)}.`;
  };
  const diffView = (L) => {
    if (!L || !L.diff) return '';
    const fam = (L.diff.families || []).map((f) => html`<div class="row"><b>${f.label}</b><span class="sub">${[f.added ? countLine(f.added, 'added', f.names && f.names.added) : '', f.removed ? countLine(f.removed, 'removed', f.names && f.names.removed) : '', f.changed ? countLine(f.changed, 'changed', f.names && f.names.changed) : ''].filter(Boolean).join('; ')}</span></div>`);
    const texts = (L.diff.textsChanged || []).map((t) => TEXTS[t] || t);
    return html`<div class="sub">${L.diff.total} records added, removed or changed.</div>${fam}${texts.length ? html`<div class="row"><b>Texts</b><span class="sub">Changed: ${texts.join(', ')}</span></div>` : ''}`;
  };
  const rolloutLine = (L) => {
    const r = L && L.rollout; if (!r) return '';
    if (r.error) return html`<div class="note bad" role="alert">The staff roll-out could not run: ${r.error} Run it from the Roll-outs page.</div>`;
    if (r.decision_needed > 0) return html`<div class="note" data-testid="official-decisions">${r.decision_needed} staff ${r.decision_needed === 1 ? 'edit differs' : 'edits differ'} from the new official wording and ${r.decision_needed === 1 ? 'needs' : 'need'} your decision. <a href="#/staff/rollouts" data-testid="official-to-rollouts">Open Roll-outs</a></div>`;
    return html`<div class="sub">Staff roll-out: ${r.rolled_out} replaced, ${r.cleared} already matched, ${r.kept} kept. Nothing needs a decision.</div>`;
  };
  const officialPanel = (adm) => {
    if (!o) return html`<h3>Official rules data</h3>${unavailable('Official rules data')}`;
    const inst = o.installed, c = o.check, j = o.job, L = o.last, busy = running();
    const inUse = inst ? inst.version : null;
    const from = !inst ? 'No official data is installed on this computer.' : inst.origin === 'feed' ? `Rolled in from the official feed${inst.pulledAtUtc ? ' on ' + when(inst.pulledAtUtc) : ''}.` : `Shipped with the app (VerboseBard fan pack${inst.pulledAtUtc ? ', pulled ' + when(inst.pulledAtUtc) : ''}).`;
    const can = !!(c && c.canRollIn) && !busy;
    return html`<h3>Official rules data</h3>
      <div class="card" data-testid="official-panel">
        <div class="row"><span class="chip ${inst ? 'g' : ''}" data-testid="official-inuse">${inst ? 'In use: ' + inUse : 'None installed'}</span><span class="sub">${from}</span></div>
        <div class="sub" data-testid="official-check-line">${checkLine(c, inUse)}</div>
        ${c && c.result === 'newer' && !c.canRollIn && o.canRollIn && !busy ? html`<div class="sub">That check is more than a day old. Check again before rolling in.</div>` : ''}
        ${!o.canRollIn ? html`<div class="sub">This copy of the app has no data folder to keep a new version in, so it can look but not roll in.</div>` : ''}
        ${busy ? html`<div class="sub" role="status" aria-live="polite" data-testid="official-job">Rolling in ${j.version}: ${STEPS[j.step] || j.step}${j.total ? ` (${j.done} of ${j.total})` : ''}. ${j.requests} ${j.requests === 1 ? 'request' : 'requests'} so far.</div>${j.total ? html`<progress max="${j.total}" value="${j.done}" aria-label="Download progress"></progress>` : ''}` : ''}
        ${j && j.state === 'failed' ? html`<div class="note bad" role="alert" data-testid="official-job-failed">${j.message}</div>` : ''}
        ${j && j.state === 'done' && !busy ? html`<div class="sub" data-testid="official-job-done">${j.message}</div>` : ''}
        ${adm ? html`<div class="row"><button type="button" class="ib" data-act="cncheck" data-testid="official-check" ${busy ? 'disabled' : ''} ${named("Check for new version")}>${icon("newversion")}</button>${can ? html`<button type="button" class="ib gold" data-act="cnrollin" data-v="${c.latest}" data-testid="official-rollin" ${named('Roll in ' + c.latest)}>${icon("download")}</button>` : ''}</div>
        <div class="sub">A check asks ${o.feed ? o.feed.host : 'the official feed'} one question and is remembered for a day. Rolling in is a second step that asks you again first. Nothing here runs on a timer.</div>` : ''}
        ${L && !busy ? html`<h3>Last roll-in</h3><div class="sub" data-testid="official-last">${L.version}${L.previous ? ` (was ${L.previous})` : ''}, ${when(L.at)}, ${L.requests} requests. ${L.previous ? `Version ${L.previous} is still kept on this computer.` : ''}</div>${diffView(L)}${rolloutLine(L)}` : ''}
      </div>`;
  };
  return {
    async load() { const [r, s] = await Promise.all([soft(api.get('/api/staff/connections')), soft(api.get('/api/staff/official'))]); d = r; o = s; poll(); },
    unmount() { gone = true; if (timer) clearTimeout(timer); timer = null; },
    view() {
      const adm = isAdmin();
      if (!d) return html`${unavailable('Connections')}`;
      const c = d.config || {};
      return html`${adm ? '' : adminOnly()}<div class="sub">Where official rules data comes from. "Official data (installed copy)" reads the version installed on this computer and never contacts Angel's Sword; the simulated source is only for trying the flow. A saved credential is never shown again.</div>
        ${officialPanel(adm)}
        <h3>Source and sync</h3>
        <div class="row"><span class="chip">${c.state || 'Not connected'}</span>${c.lastSync ? html`<span class="sub">Last sync ${when(c.lastSync)}</span>` : ''}</div>
        <form class="card" data-form="conn" data-testid="form-conn">${fld('Source', 'cn-a', html`<select id="cn-a" name="adapter" ${adm ? '' : 'disabled'}>${(d.adapters || []).map((a) => html`<option value="${a.id}" ${c.adapter === a.id ? 'selected' : ''}>${a.label}${a.simulated ? ' (simulated)' : ''}</option>`)}</select>`)}
        <div class="row">${fld('Address', 'cn-u', html`<input id="cn-u" name="url" value="${c.url || ''}" ${adm ? '' : 'disabled'}>`)}${fld('Sign-in method', 'cn-au', html`<select id="cn-au" name="auth" ${adm ? '' : 'disabled'}>${['none', 'token', 'basic'].map((a) => html`<option ${c.auth === a ? 'selected' : ''}>${a}</option>`)}</select>`)}</div>
        ${fld('Credential', 'cn-c', html`<input id="cn-c" name="credential" type="password" autocomplete="off" placeholder="${c.credentialSaved ? 'A credential is saved. Type to replace it.' : 'Not set'}" ${adm ? '' : 'disabled'}>`, c.credentialSaved ? 'Saved on the server, encrypted. It cannot be read back.' : '')}
        <fieldset class="f"><legend>Pull</legend>${['monsters', 'abilities', 'rulebook', 'compendium'].map((k) => html`<label class="opt" for="cn-p-${k}"><input type="checkbox" id="cn-p-${k}" name="pull-${k}" ${c.pull && c.pull[k] ? 'checked' : ''} ${adm ? '' : 'disabled'}><span>${k}</span></label>`)}</fieldset>
        ${fld('When a staff edit differs from the official text', 'cn-k', html`<select id="cn-k" name="keep" ${adm ? '' : 'disabled'}>${[['review', 'Send it to me to review'], ['official', 'Use the official text'], ['staff', 'Keep the staff edit']].map(([k, l]) => html`<option value="${k}" ${c.keep === k ? 'selected' : ''}>${l}</option>`)}</select>`)}
        <label class="opt" for="cn-auto"><input type="checkbox" id="cn-auto" name="autoSync" ${c.autoSync ? 'checked' : ''} ${adm ? '' : 'disabled'}><span>Sync automatically</span></label>
        ${adm ? html`<div class="row"><button type="submit" class="ib gold" ${named("Save")}>${icon("save")}</button><button type="button" class="ib" data-act="cntest" ${named("Test connection")}>${icon("connect")}</button><button type="button" class="ib" data-act="cnsync" ${named("Sync now")}>${icon("refresh")}</button></div>` : ''}</form>
        <h3>Log</h3>${(d.log || []).map((l) => html`<div class="row"><span class="sub">${when(l.at)}</span><span>${l.message}</span></div>`)}${(d.log || []).length ? '' : html`<div class="sub">No activity yet.</div>`}`;
    },
    events: {
      click: {
        cncheck: () => run(S, async () => {
          const r = await api.post('/api/staff/official/check', {}); const c = r.check || {};
          const said = c.result === 'error' ? `The check did not work: ${c.message}` : c.result === 'newer' ? `Version ${c.latest} is available.` : c.result === 'up_to_date' ? 'You already have the latest version.' : `The feed reports ${c.latest}, which is older than the one in use.`;
          toast(r.asked ? said : said + ' (Remembered from the last check; the site was not asked again.)', c.result === 'error' ? 'error' : undefined);
        }),
        async cnrollin(el) {
          const v = el.dataset.v, host = o && o.feed ? o.feed.host : 'the official feed', cur = o && o.installed ? o.installed.version : null;
          if (!(await confirmDialog({ title: `Roll in ${v}?`, text: `This downloads version ${v} from ${host} once: about 550 requests, 4 at a time, pausing if the site asks to slow down. Nothing changes until all of it has arrived and passed its checks. ${cur ? 'Version ' + cur + ' is kept on this computer. ' : ''}Staff edits that differ from the new official wording are sent to Roll-outs for your decision. Recorded in the audit log.`, yes: `Roll in ${v}`, no: 'Not yet' }))) return;
          run(S, async () => { await api.post('/api/staff/official/roll-in', { version: v, confirm: true }); toast(`Rolling in ${v}. Progress shows here.`); });
        },
        cntest: () => run(S, async () => { const r = await api.post('/api/staff/connections/test', {}); toast(r.message || 'Tested.'); }), cnsync: () => run(S, async () => { const r = await api.post('/api/staff/connections/sync', {}); toast(r.ok === false ? r.message : 'Sync finished.'); }),
      },
      submit: { conn(f) { const x = new FormData(f); const body = { adapter: x.get('adapter'), url: x.get('url') || '', auth: x.get('auth'), pull: Object.fromEntries(['monsters', 'abilities', 'rulebook', 'compendium'].map((k) => [k, x.get('pull-' + k) === 'on'])), keep: x.get('keep'), autoSync: x.get('autoSync') === 'on' }; const cr = String(x.get('credential') || ''); if (cr) body.credential = cr; run(S, () => api.put('/api/staff/connections', body), 'Saved. Recorded in the audit log.'); } },
    },
  };
}
