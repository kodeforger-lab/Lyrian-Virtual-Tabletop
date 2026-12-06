// table/dialogs.js: the table's dialogs: token details, a new zone, the pause signal, and the "send to another scene" prompt.
import { html, dialog, confirmDialog, toast, morph } from '../ui.js';
import { api } from '../api.js';
import { dimsOf } from './map.js';
import { scenePath } from './panels.js';
import { icon, named } from '../symbols.js';
import { activeScene, snap, act, store, say, PAUSE, gameId, ui } from './context.js';
import { events } from './context.js';

// ---------------------------------------------------------------- dialogs
function colorOf(v) { return /^#[0-9a-fA-F]{6}$/.test(v || '') ? v : '#7fa6c4'; }
export function tokenDialog(id, at) {
  const sc = activeScene(); if (!sc) return;
  const t = id ? sc.tokens.find((x) => x.id === id) : null; if (id && !t) return;
  const s = snap(), others = s.scenes.filter((x) => x.id !== sc.id);
  // v0.5.0 (HB-04): a token placed from an entry carries its actions. The GM presses one here; the server takes the cost and rolls.
  const RES = { mana: 'Mana', ap: 'AP', rp: 'RP' };
  let cur = t;
  const acts = () => { const e = cur && cur.entry; if (!e || !(e.actions.length || Object.keys(e.pool).length)) return '';
    return html`<fieldset class="hblist" data-testid="tok-actions"><legend>Actions from ${e.name}</legend>
      <div class="row">${Object.entries(e.pool).map(([k, p]) => html`<span class="chip" data-testid="tok-pool-${k}">${RES[k]} ${p.cur} of ${p.max}</span>`)}${Object.keys(e.pool).length ? html`<button type="button" class="ib sm" data-act="refill" data-testid="tok-refill" ${named('Refill Mana, AP and RP')}>${icon('refresh')}</button>` : ''}<span class="grow"></span><label class="opt" for="tk-acthid"><input type="checkbox" id="tk-acthid" ${cur.hidden ? 'checked disabled' : ''}><span>Roll hidden</span></label></div>
      ${e.actions.map((a) => html`<div class="row hbact" data-key="ta-${a.id}" data-testid="tok-action"><div class="grow"><b>${a.name}</b> <span class="sub">${[a.costs.map(([k, n]) => `${n} ${RES[k]}`).join(a.choice ? ' or ' : ', '), a.range, ...(a.keywords || [])].filter(Boolean).join(' · ')}</span><div class="sub">${[a.dice ? `to hit ${a.dice}` : '', a.dmg ? `damage ${a.dmg}${a.damageType ? ` ${a.damageType}` : ''}` : '', a.times > 1 ? `${a.times} times` : ''].filter(Boolean).join(', ') || 'No roll'}</div>${a.effect ? html`<div class="sub">${a.effect}</div>` : ''}</div>
        ${a.choice ? html`<label class="f" for="tk-pay-${a.id}"><span class="sr">Pay ${a.name} with</span><select id="tk-pay-${a.id}" data-pay="${a.id}">${a.costs.map(([k, n]) => html`<option value="${k}">${n} ${RES[k]}</option>`)}</select></label>` : ''}
        <button type="button" class="ib sm gold" data-act="useact" data-a="${a.id}" data-testid="tok-action-use" ${named(`Use ${a.name}`)}>${icon('roll')}</button></div>`)}</fieldset>`; };
  const useAct = async (body, path) => { let r; try { r = await api[path ? 'put' : 'post'](`/api/games/${encodeURIComponent(gameId)}/table/tokens/${encodeURIComponent(t.id)}${path || '/actions/use'}`, body); } catch (e) { if (e.code === 'insufficient' && !path && await confirmDialog({ title: 'Not enough left', text: `${e.message} Use it anyway?`, yes: 'Use it anyway' })) return useAct({ ...body, allowShort: true }); toast(e.message, 'error'); return; } if (r && r.token) cur = r.token; const box = d.el.querySelector('[data-testid="tok-actions"]'); if (box) morph(box.parentNode, html`${acts()}`); };
  const d = dialog({
    title: t ? `Edit ${t.name}` : 'New token', testid: 'token-dialog',
    body: html`<div class="tokacts">${t ? acts() : ''}</div><form data-form="tok"><div class="row"><label class="f grow" for="tk-n">Name<input id="tk-n" name="name" required maxlength="40" value="${t ? t.name : ''}"></label><label class="f" for="tk-c">Colour<input id="tk-c" name="color" type="color" value="${colorOf(t && t.color)}"></label></div>
      <div class="row"><label class="f" for="tk-h">HP now<input id="tk-h" class="nin" name="hp" type="number" min="0" max="99999" value="${t && t.hp != null ? t.hp : ''}"></label><label class="f" for="tk-m">HP max<input id="tk-m" class="nin" name="max" type="number" min="0" max="99999" value="${t && t.max != null ? t.max : ''}"></label><label class="f" for="tk-s">Size<select id="tk-s" name="r">${[['Small', 0.3], ['Medium', 0.45], ['Large', 0.9], ['Huge', 1.35]].map(([l, f]) => html`<option value="${f}" ${t && Math.abs((t.r || 0) / (sc.cell || 40) - f) < 0.12 ? 'selected' : (!t && f === 0.45 ? 'selected' : '')}>${l}</option>`)}</select></label></div>
      <label class="opt" for="tk-npc"><input type="checkbox" id="tk-npc" name="npc" ${!t || t.npc ? 'checked' : ''}><span>NPC (not a player's token)</span></label>
      <label class="opt" for="tk-hid"><input type="checkbox" id="tk-hid" name="hidden" ${t && t.hidden ? 'checked' : ''}><span>Hidden from players</span></label>
      ${t ? html`<label class="f" for="tk-st">Status tags, separated by commas<input id="tk-st" name="status" maxlength="120" value="${(t.status || []).join(', ')}"></label><label class="f" for="tk-ib">Initiative bonus<input id="tk-ib" class="nin" name="ib" type="number" min="-99" max="99" value="${t.ib || 0}"></label>` : s.characters.length ? html`<label class="f" for="tk-ch">Character<select id="tk-ch" name="characterId"><option value="">None, a plain token</option>${s.characters.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select></label>` : ''}
      <fieldset class="hblist" data-testid="tok-light"><legend>Light and sight (dynamic lighting)</legend>
      <div class="row"><label class="f" for="tk-lf">Light it casts (ft)<input id="tk-lf" class="nin" name="lightFt" type="number" min="0" max="600" step="5" value="${t && t.light && t.light.set !== null && t.light.set !== undefined ? t.light.set : ''}" placeholder="${t && t.light && t.light.from && t.light.from !== 'GM' ? 'equipped' : 'none'}" data-testid="tok-lightft"></label><label class="opt" for="tk-lo"><input type="checkbox" id="tk-lo" name="lightOn" ${!t || !t.light || t.light.on ? 'checked' : ''}><span>Lit</span></label>
      <label class="f" for="tk-dv">Darkvision (ft)<input id="tk-dv" class="nin" name="darkvision" type="number" min="0" max="600" step="5" value="${(t && t.vis && t.vis.set.dark) || 0}" data-testid="tok-darkvision"></label><label class="f" for="tk-nv">Nightvision (ft)<input id="tk-nv" class="nin" name="nightvision" type="number" min="0" max="600" step="5" value="${(t && t.vis && t.vis.set.night) || 0}" data-testid="tok-nightvision"></label></div>
      <div class="sub">${t && t.light && t.light.from && t.light.from !== 'GM' ? `Carrying a lit ${t.light.from}: ${t.light.ft} ft. ` : ''}Leave the light empty to use what the character has equipped (a Torch or Northi Lantern is 30 ft). Darkvision is 60 ft and nightvision 120 ft in the rulebook; sight from the character's own abilities and equipped items is added without typing it here.</div></fieldset>
    <div class="row">${t ? html`<button type="button" class="ib danger" data-act="del" ${named("Delete token")}>${icon("trash")}</button>${others.length ? html`<label class="f" for="tk-send"><span class="sr">Send to scene</span><select id="tk-send" data-change="send"><option value="">Send to scene...</option>${others.map((x) => html`<option value="${x.id}">${x.name}</option>`)}</select></label>` : ''}` : ''}<span class="grow"></span><button type="button" class="ib" data-act="close" ${named("Cancel")}>${icon("close")}</button><button type="submit" class="ib gold" ${named(t ? 'Save' : 'Add token')}>${icon(t ? 'save' : 'addtoken')}</button></div></form>`,
    events: {
      click: { useact(el) { const pay = d.el.querySelector(`[data-pay="${el.dataset.a}"]`); const hid = d.el.querySelector('#tk-acthid'); return useAct({ actionId: el.dataset.a, ...(pay ? { picks: { [pay.value]: true } } : {}), ...(hid && hid.checked ? { hidden: true } : {}) }); }, refill() { return useAct({ refill: true }, '/pool'); }, async del() { if (await confirmDialog({ title: `Delete ${t.name}?`, text: 'The token is removed from the board.', yes: 'Delete token', no: 'Keep it', danger: true })) { d.close(); act(() => store.call('DELETE', `/tokens/${encodeURIComponent(t.id)}`), 'Token deleted.'); } } },
      change: { send(el) { if (!el.value) return; d.close(); act(() => store.call('POST', `/tokens/${encodeURIComponent(t.id)}/send`, { sceneId: el.value }), 'Token sent.'); } },
      submit: {
        async tok(f) {
          const v = new FormData(f), cell = sc.cell || 40, n = (x) => (x === '' || x === null ? null : Math.max(0, Math.round(+x)));
          const body = { name: String(v.get('name')).trim(), color: v.get('color'), npc: v.get('npc') === 'on', hidden: v.get('hidden') === 'on', r: Math.round(cell * +v.get('r')), hp: n(v.get('hp')), max: n(v.get('max')) };
          if (t) { body.status = String(v.get('status') || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 8); body.ib = Math.max(-99, Math.min(99, Math.round(+v.get('ib') || 0))); }
          else { body.x = at.x; body.y = at.y; if (v.get('characterId')) { body.characterId = v.get('characterId'); body.npc = false; } }
          if (body.hp === null && body.max === null) { delete body.hp; delete body.max; }
          // dynamic lighting: an empty light means "what the character has equipped"
          { const lf = String(v.get('lightFt') ?? '').trim(); body.lightFt = lf === '' ? null : Math.max(0, Math.min(600, Math.round(+lf) || 0)); body.lightOn = v.get('lightOn') === 'on'; body.darkvision = Math.max(0, Math.min(600, Math.round(+v.get('darkvision') || 0))); body.nightvision = Math.max(0, Math.min(600, Math.round(+v.get('nightvision') || 0))); }
          const ok = await act(() => (t ? store.call('PATCH', `/tokens/${encodeURIComponent(t.id)}`, body) : store.call('POST', `${scenePath(sc)}/tokens`, body)), t ? 'Saved.' : 'Token added.');
          if (ok) d.close();
        },
      },
    },
  });
}
export function addTokenAt(p) { const sc = activeScene(), d = dimsOf(sc), cell = d.cell; tokenDialog(null, { x: Math.min(d.W - 1, Math.floor(p.x / cell) * cell + cell / 2), y: Math.min(d.H - 1, Math.floor(p.y / cell) * cell + cell / 2) }); }
export function addZone(rect) {
  const sc = activeScene(), others = snap().scenes.filter((x) => x.id !== sc.id);
  // v0.5.5: the planner is putting a load zone made on the expedition map where it belongs
  if (ui.plan && ui.plan.placing) { const zid = ui.plan.placing; ui.plan.placing = ''; ui.tool = 'select'; act(async () => { await store.call('PATCH', `/expedition/zones/${encodeURIComponent(zid)}`, { sceneId: sc.id, ...rect }); await store.reload(); }, 'Load zone placed.'); return; }
  const d = dialog({ title: 'New zone', testid: 'zone-dialog', body: html`<form data-form="zone"><label class="f" for="zn-l">Label<input id="zn-l" name="label" maxlength="40" placeholder="Stairs down"></label><label class="f" for="zn-t">Leads to<select id="zn-t" name="to" data-testid="zone-to">${others.map((x) => html`<option value="${x.id}">${x.name}</option>`)}<option value="__new">A new scene, made and linked</option></select></label><div class="row"><span class="grow"></span><button type="button" class="ib" data-act="close" ${named("Cancel")}>${icon("close")}</button><button type="submit" class="ib gold" ${named("Add zone")}>${icon("plus")}</button></div></form>`,
    events: { submit: { async zone(f) { const v = new FormData(f); const label = String(v.get('label') || '').trim(); const ok = await act(async () => { let to = v.get('to'); if (to === '__new') to = (await store.call('POST', '/scenes', { name: (label || `${sc.name}: next`).slice(0, 60) })).scene.id; await store.call('POST', `${scenePath(sc)}/zones`, { ...rect, label, to }); await store.reload(); }, 'Zone added.'); if (ok) d.close(); } } } });
}
export function pauseDialog() {
  let kind = 'pause', anon = false;
  const draw = () => html`<form data-form="sig"><fieldset class="f"><legend>What do you need?</legend>${PAUSE.map(([k, l]) => html`<label class="opt" for="ps-${k}"><input type="radio" name="kind" id="ps-${k}" value="${k}" data-change="pk" ${kind === k ? 'checked' : ''}><span><b>${l}</b></span></label>`)}</fieldset><label class="opt" for="ps-anon"><input type="checkbox" id="ps-anon" data-change="pa" ${anon ? 'checked' : ''}><span>Send without my name</span></label><div class="row"><button type="button" class="ib" data-act="close" ${named("Cancel")}>${icon("close")}</button><button type="submit" class="ib gold" ${named("Send to the GM")}>${icon("letter")}</button></div></form>`;
  const d = dialog({ title: 'What do you need?', testid: 'pause-dialog', body: draw(), events: { change: { pk(el) { kind = el.value; }, pa(el) { anon = el.checked; } }, submit: { async sig() { try { await api.post(`/api/games/${encodeURIComponent(gameId)}/safety-signal`, { anonymous: anon, kind }); d.close(); say('The GM has been told. You do not need to say why.'); } catch (e) { say(e.message, 'error'); } } } } });
}
/** v0.5.4: a player used a prop that leads to another scene. The GM chooses who goes; nobody moves until then. */
export function linkPrompt() {
  const lp = store.st.linkPrompt; if (!lp) return; store.st.linkPrompt = null;
  const s = snap(), here = s.scenes.find((x) => x.id === lp.sceneId), who = here ? here.tokens.filter((t) => !t.npc) : [];
  const swap = s.live.length >= 2 && !s.live.includes(lp.to.id) && s.live.includes(lp.sceneId);
  const d = dialog({ title: `${lp.by.name} uses ${lp.name}`, testid: 'link-prompt', body: html`<form data-form="travel"><p>${lp.name} leads to ${lp.to.name}. Who goes?</p>
    <fieldset class="hblist"><legend>In ${here ? here.name : 'the scene'}</legend>${who.map((t) => html`<label class="opt" for="lp-${t.id}"><input type="checkbox" id="lp-${t.id}" name="tok" value="${t.id}" ${swap || t.characterId === lp.by.characterId ? 'checked' : ''} ${swap ? 'disabled' : ''}><span>${t.name}</span></label>`)}</fieldset>
    <p class="sub">${swap ? `Two scenes are live, so this view becomes ${lp.to.name} and everyone in it goes along.` : s.live.includes(lp.to.id) ? `${lp.to.name} is already live.` : `If everyone goes, the table moves to ${lp.to.name}. If some stay, the table splits and ${here ? here.name : 'this scene'} stays the master scene.`}</p>
    <div class="row"><button type="button" class="pill" data-act="close">Leave them here</button><button type="submit" class="pill gold" data-act="go" data-testid="link-go">Send to ${lp.to.name}</button></div></form>`,
    events: { submit: { travel(f) { const ids = swap ? who.map((t) => t.id) : [...f.querySelectorAll('input[name="tok"]:checked')].map((x) => x.value); if (!ids.length) return; d.close(); act(() => store.call('POST', `/props/${encodeURIComponent(lp.propId)}/travel`, { tokenIds: ids }), 'Sent.'); } } } });
}
export function zonePrompt() {
  const zp = store.st.zonePrompt; if (!zp) return; store.st.zonePrompt = null;
  const to = snap().scenes.find((x) => x.id === zp.zone.to);
  const d = dialog({ title: `${zp.name} left a zone`, testid: 'zone-prompt', body: html`<p>${zp.name} moved out of ${zp.zone.label || 'the zone'}. ${to ? html`Send them to ${to.name}?` : 'The scene it leads to no longer exists.'}</p><div class="row"><button type="button" class="pill" data-act="close">Leave them here</button>${to ? html`<button type="button" class="pill gold" data-act="go">Send to ${to.name}</button>` : ''}</div>`, events: { click: { go() { d.close(); act(() => store.call('POST', `/tokens/${encodeURIComponent(zp.tokenId)}/send`, { sceneId: zp.zone.to }), 'Token sent.'); } } } });
}
