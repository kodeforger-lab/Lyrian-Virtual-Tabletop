// staff/pagesmgr.js (v0.3.11): the web editor's Pages tab. Staff create pages of their own (#/p/<slug>), remove them (old links go to a
// page they choose), and arrange the site menu: order, labels, groups, hidden. Menu changes are a draft until published, like the footer.
import { html, api, fld } from './common.js';
import { toast, dialog, confirmDialog } from '../ui.js';
import { icon, named } from '../symbols.js';
import { snd } from '../sound.js';

const GROUPS = [['', 'Top (no group)'], ['Play', 'Play'], ['Library', 'Library'], ['Community', 'Community'], ['Account', 'Account']];
const slugOf = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');

/** host: { pages() (the editor's page list), go(key), reload(), update() } */
export function pagesManager(host) {
  let mine = [], starters = [], nav = [], available = [], navDraft = false, tpls = [];
  async function load() {
    const [c, n, t] = await Promise.all([api.get('/api/custom-pages').catch(() => ({ pages: [] })), api.get('/api/nav/draft').catch(() => null), api.get('/api/templates').catch(() => ({ templates: [] }))]);
    mine = c.pages || []; starters = c.starters || []; tpls = t.templates || [];
    if (n) { nav = n.items.map(({ route, label, group, hidden }) => ({ route, label, group, hidden: !!hidden })); available = n.available || []; navDraft = !!n.draft; }
  }
  const titleOf = (route) => (available.find((a) => a.route === route) || {}).title || route;
  async function saveNav() {
    try { const r = await api.put('/api/nav/draft', { items: nav }); nav = r.items.map(({ route, label, group, hidden }) => ({ route, label, group, hidden: !!hidden })); navDraft = true; host.preview(); } catch (e) { snd.error(); toast(e.message, 'error'); }
    host.update();
  }
  const moveNav = (i, j) => { if (j < 0 || j >= nav.length) return; [nav[i], nav[j]] = [nav[j], nav[i]]; saveNav(); };

  function newPageDialog() {
    let title = '', slug = '', touched = false;
    const body = () => html`<form data-form="pmnew" data-testid="newpage-form">
      <div class="row">${fld('Page title', 'pn-t', html`<input id="pn-t" name="title" required maxlength="60" data-input="pmtitle" value="${title}" autofocus>`)}
      ${fld('Web address', 'pn-s', html`<span class="row"><span class="sub">#/p/</span><input id="pn-s" name="slug" required maxlength="40" data-input="pmslug" value="${slug}"></span>`, 'Lower-case letters, numbers and dashes.')}</div>
      <fieldset class="f"><legend>Start from</legend>
        <label class="opt"><input type="radio" name="start" value="blank" checked><span>Blank: header and footer only</span></label>
        ${starters.map((s) => html`<label class="opt"><input type="radio" name="start" value="starter:${s}"><span>Starter: ${{ guide: 'Guide (hero, steps, questions)', article: 'Article (hero, columns)', landing: 'Landing (hero, features, call to action)' }[s] || s}</span></label>`)}
        ${tpls.length ? html`<label class="opt"><input type="radio" name="start" value="template"><span>A saved template</span></label><select name="tpl" aria-label="Saved template">${tpls.map((t) => html`<option value="${t.id}">${t.name}</option>`)}</select>` : ''}
        <label class="opt"><input type="radio" name="start" value="copy"><span>A copy of another page</span></label><select name="copyFrom" aria-label="Page to copy">${host.pages().map((p) => html`<option value="${p.key}">${p.title || p.key}</option>`)}</select>
      </fieldset>
      <fieldset class="f"><legend>Where it appears</legend>
        <label class="opt"><input type="checkbox" name="menu" checked><span>In the site menu, after</span></label><select name="after" aria-label="Menu position">${nav.map((n) => html`<option value="${n.route}" ${n.route === 'worldmap' ? 'selected' : ''}>${n.label}</option>`)}</select>
        <label class="opt"><input type="checkbox" name="homeLink"><span>Add a link tile on Home</span></label>
        <label class="opt"><input type="checkbox" name="footer"><span>In a footer column</span></label><select name="footerCol" aria-label="Footer column"><option value="0">First column</option><option value="1">Second column</option><option value="2">Third column</option></select>
      </fieldset>
      ${fld('Who can open it', 'pn-a', html`<select id="pn-a" name="aud"><option value="all">Everyone</option><option value="in">Signed-in visitors</option></select>`)}
      <div class="sub">The page starts as a draft. Nothing shows on the site until you publish it. Menu, Home and footer changes are drafts too.</div>
      <div class="row"><button type="button" class="ib" data-act="close" ${named('Cancel')}>${icon('close')}</button><button type="submit" class="ib gold" data-testid="newpage-create" ${named('Create page')}>${icon('check')}</button></div></form>`;
    const d = dialog({ title: 'New page', wide: true, testid: 'newpage-dialog', body: body(), events: {
      input: {
        pmtitle(el) { title = el.value; if (!touched) { slug = slugOf(title); const s = d.el.querySelector('#pn-s'); if (s) s.value = slug; } },
        pmslug(el) { touched = true; slug = el.value; },
      },
      submit: {
        async pmnew(f) {
          const x = new FormData(f); const st = String(x.get('start') || 'blank');
          const b = { title: String(x.get('title')).trim(), slug: String(x.get('slug')).trim().toLowerCase(), aud: x.get('aud'), start: st.startsWith('starter:') ? 'starter' : st === 'copy' ? 'copy' : 'blank' };
          if (st.startsWith('starter:')) b.starter = st.slice(8);
          if (st === 'copy') b.copyFrom = x.get('copyFrom');
          if (x.get('menu')) b.menu = { after: String(x.get('after')) };
          if (x.get('homeLink')) b.homeLink = true;
          if (x.get('footer')) b.footerCol = Number(x.get('footerCol'));
          try {
            const r = await api.post('/api/custom-pages', b);
            if (st === 'template' && x.get('tpl')) await api.post(`/api/pages/${encodeURIComponent(r.page.key)}/apply-template`, { templateId: x.get('tpl') });
            snd.confirm(); d.close();
            toast(`Created "${r.page.title}" as a draft.${r.touched.length ? ' Also changed (as drafts): ' + r.touched.join(', ') + '.' : ''}`);
            await load(); host.go(r.page.key);
          } catch (e) { snd.error(); toast(e.message, 'error'); }
        },
      },
    } });
  }

  function removeDialog(p) {
    const targets = [{ route: 'home', title: 'Home' }].concat(available.filter((a) => a.route !== 'home' && a.route !== p.route && (a.builtIn || a.live)));
    const d = dialog({ title: `Remove "${p.title}"?`, testid: 'removepage-dialog', body: html`<form data-form="pmrm">
      <p>It leaves the menu and its address stops working. Links and tiles that point to it will send people to:</p>
      ${fld('Send old links to', 'pr-r', html`<select id="pr-r" name="redirect">${targets.map((a) => html`<option value="${a.route}">${a.title}</option>`)}</select>`)}
      <label class="opt"><input type="checkbox" name="keep" checked><span>Keep its history so staff can restore it</span></label>
      <div class="row"><button type="button" class="ib" data-act="close" ${named('Keep the page')}>${icon('close')}</button><button type="submit" class="ib danger" data-testid="removepage-yes" ${named('Remove page')}>${icon('trash')}</button></div></form>`, events: {
      submit: { async pmrm(f) { const x = new FormData(f); try { await api.del('/api/custom-pages/' + encodeURIComponent(p.slug), { redirect: x.get('redirect'), keepHistory: !!x.get('keep') }); snd.confirm(); d.close(); toast(`Removed "${p.title}". Recorded in the audit log.`); await load(); host.reload(p.key); } catch (e) { snd.error(); toast(e.message, 'error'); } } },
    } });
  }

  // v0.5.1 (the owner's board "Pages · create, remove and reorder page links"): each row says what the page is and where it shows.
  const inMenu = (route) => nav.some((n) => n.route === route && !n.hidden);
  const panel = () => html`
    <span class="lbl">Pages · site menu order</span>
    <h3>Your pages</h3>
    <div class="row"><button type="button" class="ib gold sm" data-act="pmnewdlg" data-testid="new-page" ${named('New page')}>${icon('plus')}</button><span class="sub">Pages you make live at #/p/address. Built-in pages can be renamed, moved or hidden in the menu below, but not removed.</span></div>
    ${mine.length ? mine.map((p) => html`<div class="brow" data-key="${p.slug}" data-testid="cpage-${p.slug}"><span class="chip ${p.status === 'removed' ? '' : p.live ? 'g' : 't'}">${p.status === 'removed' ? 'Removed' : p.live ? 'Live' : 'Draft only'}</span>${p.status === 'removed' ? '' : html`<span class="chip" data-testid="cpage-where">${inMenu(p.route) ? 'in menu' : nav.some((n) => n.route === p.route) ? 'hidden in menu' : 'not in menu'}</span>`}<span class="grow"><b>${p.title}</b> <span class="sub">#/${p.route}${p.aud === 'in' ? ' · signed-in visitors' : ''}${p.status === 'removed' && p.redirect ? ' · links go to ' + titleOf(p.redirect) : ''}</span></span>
      ${p.status === 'removed' ? (p.hasHistory ? html`<button type="button" class="ib sm" data-act="pmrestore" data-slug="${p.slug}" ${named('Restore')}>${icon('undo')}</button>` : '') : html`<button type="button" class="ib sm" data-act="pmopen" data-key="${p.key}" ${named('Edit this page')}>${icon('edit')}</button><button type="button" class="ib sm danger" data-act="pmrm" data-slug="${p.slug}" ${named('Remove page')}>${icon('trash')}</button>`}</div>`) : html`<div class="sub">No pages of your own yet.</div>`}
    <h3>Site menu</h3>
    <div class="sub">Built-in pages can be renamed, moved or hidden, not removed. Drag a row by its grip, or use the arrows.</div>
    <div class="note" data-testid="menu-state">${navDraft ? 'Menu draft, not live. Publish it here or with a page (Publish tab).' : 'This is the live menu. Any change makes a draft.'}</div>
    <div class="row">${navDraft ? html`<button type="button" class="ib gold sm" data-act="pmnavpub" data-testid="menu-publish" ${named('Publish the menu')}>${icon('publish')}</button><button type="button" class="ib sm danger" data-act="pmnavdis" ${named('Discard the menu draft')}>${icon('trash')}</button>` : ''}</div>
    ${nav.map((n, i) => html`<div class="arow navrow ${n.hidden ? 'off' : ''}" draggable="true" data-drag="navrow" data-i="${i}" data-key="nav-${n.route}" data-testid="menu-${n.route.replace('/', '-')}"><div class="row"><span class="grip" aria-hidden="true">::</span>
      <label class="grow f"><span class="sr">Menu label for ${titleOf(n.route)}</span><input value="${n.label}" maxlength="40" data-change="pmlabel" data-i="${i}"></label>
      <label class="f"><span class="sr">Group</span><select data-change="pmgroup" data-i="${i}">${GROUPS.map(([v, l]) => html`<option value="${v}" ${n.group === v ? 'selected' : ''}>${l}</option>`)}</select></label>
      <button type="button" class="ib sm" data-act="pmup" data-i="${i}" ${i ? '' : 'disabled'} ${named('Earlier')}>${icon('earlier')}</button><button type="button" class="ib sm" data-act="pmdown" data-i="${i}" ${i < nav.length - 1 ? '' : 'disabled'} ${named('Later')}>${icon('later')}</button>
      ${n.route === 'home' ? html`<span class="chip">Always shown</span>` : html`<button type="button" class="ib sm" data-act="pmhide" data-i="${i}" aria-pressed="${n.hidden}" ${named(n.hidden ? 'Show in the menu' : 'Hide from the menu')}>${icon(n.hidden ? 'reveal' : 'hide')}</button>`}
      ${n.route.startsWith('p/') ? html`<button type="button" class="ib sm" data-act="pmdrop" data-i="${i}" ${named('Take out of the menu (the page stays)')}>${icon('close')}</button>` : ''}</div>
      <div class="row"><span class="chip ${n.route.startsWith('p/') ? 't' : ''}" data-testid="menu-kind">${n.route === 'home' ? 'Built-in · landing' : n.route.startsWith('p/') ? 'Your page' : 'Built-in'}</span><span class="chip">${n.hidden ? 'hidden' : 'in menu'}</span><span class="sub">${titleOf(n.route)} · #/${n.route}</span></div></div>`)}
    ${(() => { const out = available.filter((a) => !nav.some((n) => n.route === a.route)); return out.length ? html`<div class="row"><label class="f grow" for="pm-add">Add a page to the menu<select id="pm-add">${out.map((a) => html`<option value="${a.route}">${a.title}</option>`)}</select></label><button type="button" class="ib sm" data-act="pmadd" ${named('Add to the menu')}>${icon('plus')}</button></div>` : ''; })()}
    <div class="sub">The Staff area always shows last, to staff only.</div>`;

  const events = {
    click: {
      pmnewdlg: () => newPageDialog(),
      pmopen: (el) => host.go(el.dataset.key),
      pmrm: (el) => removeDialog(mine.find((p) => p.slug === el.dataset.slug)),
      async pmrestore(el) { try { await api.post('/api/custom-pages/' + encodeURIComponent(el.dataset.slug) + '/restore'); snd.confirm(); toast('Page restored. Add it back to the menu if you want it there.'); await load(); host.update(); } catch (e) { toast(e.message, 'error'); } },
      pmup: (el) => moveNav(+el.dataset.i, +el.dataset.i - 1),
      pmdown: (el) => moveNav(+el.dataset.i, +el.dataset.i + 1),
      pmhide(el) { const n = nav[+el.dataset.i]; n.hidden = !n.hidden; saveNav(); },
      pmdrop(el) { nav.splice(+el.dataset.i, 1); saveNav(); },
      pmadd() { const sel = document.getElementById('pm-add'); if (!sel) return; const a = available.find((x) => x.route === sel.value); nav.push({ route: a.route, label: a.title.slice(0, 40), group: a.builtIn ? '' : 'Library', hidden: false }); saveNav(); },
      async pmnavpub() { if (!(await confirmDialog({ title: 'Publish the menu?', text: 'Everyone sees the new menu right away.', yes: 'Publish menu', no: 'Not yet' }))) return; try { await api.post('/api/nav/publish'); snd.confirm(); toast('Menu published. Recorded in the audit log.'); await load(); host.reload(); } catch (e) { toast(e.message, 'error'); } },
      async pmnavdis() { if (!(await confirmDialog({ title: 'Discard the menu draft?', text: 'The live menu stays as it is.', yes: 'Discard', no: 'Keep it', danger: true }))) return; try { await api.del('/api/nav/draft'); await load(); host.preview(); host.update(); } catch (e) { toast(e.message, 'error'); } },
    },
    change: {
      pmlabel(el) { const v = el.value.trim(); if (!v) { el.value = nav[+el.dataset.i].label; return; } nav[+el.dataset.i].label = v; saveNav(); },
      pmgroup(el) { nav[+el.dataset.i].group = el.value; saveNav(); },
    },
    dragstart: { navrow(el, e) { e.dataTransfer.setData('text/x-navrow', el.dataset.i); e.dataTransfer.effectAllowed = 'move'; } },
  };
  // Dropping one menu row on another moves it there.
  function drop(e) { const t = e.target.closest && e.target.closest('.navrow'); if (!t) return false; const from = e.dataTransfer.getData('text/x-navrow'); if (from === '') return false; e.preventDefault(); const i = +from, j = +t.dataset.i; if (i === j) return true; const [m] = nav.splice(i, 1); nav.splice(j, 0, m); saveNav(); return true; }
  return { load, panel, events, drop, hasNavDraft: () => navDraft };
}
