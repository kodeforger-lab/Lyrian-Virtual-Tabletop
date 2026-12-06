// table/view.js: the table screen as HTML (0.4.0, Open Map). A header across the top; under it the map fills the screen and every other
// part of the table (tools, turn order, chat, the quick bar, the GM's panels, the books) is a floating panel the person arranges.
// It only reads the store and the screen state; it never changes them.
import { propsLayer, searchHtml } from './props.js';
import { planning, plan, testing, expBoard, expBody, inspBody, planBar } from './planner.js';
import { fogOptions } from './ctxmenu.js';
import { html, raw, esc } from '../ui.js';
import { mapHtml, dimsOf } from './map.js';
import { hudHtml } from './viewport.js';
import { movesHtml, MOVE_IDS, winBody, bar } from './panels.js';
import { msgHtml, inTab, TABS } from './chatview.js';
import { sheetMode } from './windows.js';
import { PANEL_NAMES, POPPABLE } from './layout.js';
import { unitsBody } from './units.js';
import { compBody, journalBody, gmjBody, rulesBody } from './books.js';
import { diceMenu } from './dice.js';
import { settingsMenu, lookStyle, lookClass } from './settings.js';
import { icon, hasSymbol, named } from '../symbols.js';
import { store, ui, activeScene, act, role, snap, isGm, GE, shown, HINTS } from './context.js';
import { tokenDialog } from './dialogs.js';
import { render } from './context.js';

export const ctxFor = { get store() { return store; }, get ui() { return ui; }, activeScene: () => activeScene(), rerender: () => render(true), get act() { return act; }, openToken: () => tokenDialog(ui.sel) };
// ---------------------------------------------------------------- the Tools panel
function railBtn(t, label, o = {}) {
  // a button with an original symbol is round and iconic with a hover name; a button without one is a plain text button (owner rule, icons.js)
  const ic = o.icon || t, sym = hasSymbol(ic);
  return html`<button type="button" class="ib ${sym ? '' : 'txt'}" data-act="${o.act || 'tool'}" data-t="${t}" data-g="${o.g || 't'}" ${o.w ? raw(`data-w="${esc(o.w)}"`) : ''} data-tip="${label}" aria-label="${label}" ${o.pressed === undefined ? '' : raw(`aria-pressed="${o.pressed}"`)} data-testid="rail-${t}">${sym ? icon(ic) : label}</button>`;
}
function railHtml() {
  const r = role(), gm = r === 'gm', play = r === 'player', t = ui.tool, W = ui.wins;
  const tool = (id, label, ic) => railBtn(id, label, { pressed: t === id, icon: ic });
  const pw = (k, label, ic) => railBtn(k, label, { act: 'win', w: k, g: 'p', pressed: !!(W[k].open || W[k].popped), icon: ic || k });
  return html`<nav class="rail" aria-label="Table tools" data-testid="rail">
    ${gm || play ? html`${tool('select', 'Move')}${tool('draw', 'Draw')}${tool('line', 'Line')}${tool('erase', 'Eraser')}${tool('measure', 'Measure')}
      <button type="button" class="ib" data-act="dice" aria-expanded="${!!ui.diceOpen}" aria-pressed="${!!ui.diceOpen}" data-testid="rail-dice" ${named('Dice')}>${icon('dice')}</button>` : ''}
    ${gm ? html`<hr>${tool('fogcover', 'Hide with fog')}${tool('fogreveal', 'Reveal fog')}${tool('zone', 'Zone')}` : ''}
    <hr>${play ? pw('sheet', 'Character sheet') : ''}${gm ? html`${pw('sheet', 'Character sheet')}${pw('gm', 'GM controls')}${pw('units', 'Units', 'tokens')}` : ''}${pw('order', 'Turn order')}${pw('chat', 'Chat')}
    <hr>${pw('comp', 'Compendium', 'compendium')}${gm || play ? pw('journal', 'Journal', 'journal') : ''}${gm ? pw('gmj', 'GM journal', 'gmjournal') : ''}${pw('rules', 'Rulebook', 'rulebook')}
  </nav>`;
}
// ---------------------------------------------------------------- the header
function headHtml() {
  const s = snap(), g = store.st.game, gm = isGm(), sess = s.session;
  const label = sess === 'on' ? 'Session running' : sess === 'paused' ? 'Session paused' : 'No session running';
  const sc = activeScene();
  const sb = (a, l, sym, c = '') => html`<button type="button" class="ib sm ${c}" data-act="session" data-a="${a}" ${named(l)}>${icon(sym)}</button>`;
  return html`<header class="ttop" id="ttop" data-testid="table-header">
    <a class="ib" href="index.html#/room/${GE}" data-testid="back-room" ${named('Back to the game table lobby')}>${icon('back')}</a>
    <h1 class="tname" data-testid="table-title">${g ? g.name : 'Table'}</h1>
    <span class="chip sess ${sess === 'on' ? 'g' : sess === 'paused' ? 'b' : ''}" role="status" data-testid="session-state">${label}</span>
    ${gm ? html`<span class="sessbtns">${sess === 'off' ? sb('start', 'Start session', 'play', 'gold') : ''}${sess === 'on' ? sb('pause', 'Pause', 'pause') : ''}${sess === 'paused' ? sb('resume', 'Resume', 'play', 'gold') : ''}${sess !== 'off' ? sb('stop', 'Stop session', 'stop') : ''}</span>` : ''}
    ${gm && s.scenes.length > 1 ? html`<label class="scsel"><span class="sr">Scene shown</span><select data-change="scene" data-testid="scene-select">${s.scenes.map((x) => html`<option value="${x.id}" ${sc && sc.id === x.id ? 'selected' : ''}>${x.name}${s.live.includes(x.id) ? ' (live)' : ''}</option>`)}</select></label>` : (sc ? html`<span class="scn" data-testid="scene-name">${sc.name}</span>` : '')}
    <span class="grow"></span>
    ${role() !== 'spectator' ? html`<button type="button" class="ib sm danger" data-act="pausedlg" data-testid="pause-change" ${named('Table safety: pause or change this')}>${icon('report')}</button>` : ''}
    <span class="conn ${store.st.conn}" role="status">${store.st.conn === 'live' ? 'Connected' : store.st.conn === 'reconnecting' ? 'Reconnecting...' : 'Connecting...'}</span>
    <button type="button" class="ib" id="setBtn" data-act="settings" aria-expanded="${!!ui.settingsOpen}" aria-controls="tsettings" data-testid="table-settings-btn" ${named('Table settings')}>${icon('settings')}</button>
    <button type="button" class="ib" id="menuBtn" data-act="menu" aria-expanded="${ui.menu}" aria-controls="ttools" data-testid="menu-btn" ${named('Menu')}>${icon('menu')}</button>
    <div class="tools ${ui.menu ? 'open' : ''}" id="ttools">
      <button type="button" class="ib sm" data-act="hidewins" aria-pressed="${ui.hideWins}" ${named(ui.hideWins ? 'Show panels' : 'Hide panels')}>${icon('windows')}</button>
      ${document.fullscreenEnabled ? html`<button type="button" class="ib sm" data-act="fullscreen" ${named('Full screen')}>${icon('fullscreen')}</button>` : ''}
    </div></header>`;
}
// ---------------------------------------------------------------- panel bodies
function ribbonHtml(sc) {
  const I = sc && store.st.init[sc.id], on = sc && sc.initiative && sc.initiative.on && I && I.order && I.order.length;
  if (!on) return html`<div class="ribbon" data-testid="ribbon"><span class="sub">No encounter running.</span></div>`;
  const i = I.order.findIndex((u) => u.current), cur = I.order[i] || I.order[0];
  return html`<div class="ribbon" data-testid="ribbon"><span class="chip">Round ${I.round}</span><b class="cur">${cur.name}'s turn</b><ol class="rb-list">${I.order.map((u) => html`<li data-key="rb-${u.id}" class="${u.current ? 'cur' : ''}" ${u.current ? raw('aria-current="true"') : ''}>${u.hidden ? '(hidden) ' : ''}${u.name}</li>`)}</ol></div>`;
}
/** Read out every turn change, wherever the Turn order panel is (or whether it is open at all). */
function turnAnnounce(sc) {
  const I = sc && store.st.init[sc.id], on = sc && sc.initiative && sc.initiative.on && I && I.order && I.order.length;
  if (!on) return html`<span class="sr" aria-live="polite"></span>`;
  const i = I.order.findIndex((u) => u.current), cur = I.order[i] || I.order[0], nxt = I.order[(i + 1) % I.order.length];
  return html`<span class="sr" aria-live="polite">Round ${I.round}. ${cur.name}'s turn. Next: ${nxt.name}.</span>`;
}
const QUICK = [['hp', 'HP'], ['mana', 'Mana'], ['rp', 'RP'], ['ap', 'AP']];
function quickHtml() {
  const s = snap(), c = s.characters[0];
  if (!c) return html`<div class="strip" data-testid="strip"><div class="sub grow">You have no character at this table. Choose one in the game table lobby.</div></div>`;
  const res = c.resources || {};
  // HP, Mana, RP and AP are always on the quick bar (0.4.0), even at nothing; Shield shows when the character has one.
  return html`<div class="strip" data-testid="strip">
    <div class="who"><b>${c.name}</b><span class="sub">${c.line || ''}</span></div>
    <div class="bars">${QUICK.map(([k, l]) => bar(k, l, res[k] || { cur: 0, max: 0 }, true, c.id))}${res.shield ? bar('shield', 'Shield', res.shield, true, c.id) : ''}</div>
    ${isGm() ? '' : searchHtml()}
    ${movesHtml(c, s.session === 'off')}<div class="macros">${(c.abilities || []).filter((a) => a.pin && !MOVE_IDS.includes(a.id)).map((a) => html`<button type="button" class="pill sm gold" data-act="use" data-c="${c.id}" data-a="${a.id}" data-key="mc-${a.id}" ${s.session === 'off' ? 'disabled' : ''}>${a.name}</button>`)}<button type="button" class="ib sm" data-act="newturn" data-c="${c.id}" ${named('New turn')}>${icon('refresh')}</button></div></div>`;
}
const partyHtml = () => { const s = snap(), gm = isGm(); return html`<div class="party" aria-label="Party" data-testid="party">${s.party.map((p) => html`<span class="pp" data-key="pp-${p.characterId}"><b>${p.name}</b> ${gm ? (p.hp && p.hp.max ? html`<span class="sub">HP ${p.hp.cur}/${p.hp.max}</span>` : '') : html`<span class="sub">${p.line || ''}</span>`}</span>`)}${s.party.length ? '' : html`<span class="sub">No characters at this table yet.</span>`}</div>`; };
function scenesHtml(sc) {
  const s = snap();
  return html`<div class="scenes" role="group" aria-label="Scenes">${s.scenes.map((x) => html`<div class="scc ${sc && sc.id === x.id ? 'on' : ''}" data-key="sc-${x.id}"><b>${x.name}</b>${s.live.includes(x.id) ? html`<span class="chip g">Live</span>` : ''}${sc && sc.id === x.id ? '' : html`<button type="button" class="ib sm" data-act="showsc" data-id="${x.id}" ${named('Show')}>${icon('reveal')}</button>`}${s.live.includes(x.id) ? '' : html`<button type="button" class="ib sm gold" data-act="golive" data-id="${x.id}" ${named('Go live')}>${icon('live')}</button>`}</div>`)}<button type="button" class="ib sm" data-act="gmscenes" ${named('New scene')}>${icon('plus')}</button></div>`;
}
function chatBody() {
  const s = snap(), r = role(), me = { userId: s.me.userId, gm: r === 'gm', canTake: r === 'player' && !!s.me.characterId };
  const msgs = store.st.chat.filter((m) => inTab(m, ui.chatTab));
  return html`<div class="chat" aria-label="Chat" id="chat" data-testid="chat">
    <div class="ctabs" role="group" aria-label="Chat filter">${TABS.map(([k, l]) => html`<button type="button" data-act="ctab" data-t="${k}" aria-pressed="${ui.chatTab === k}">${l}</button>`)}</div>
    <ol class="log" role="log" aria-live="polite" aria-label="Chat messages" tabindex="0" data-testid="chat-log">${msgs.map((m) => msgHtml(m, me))}</ol>
    ${r === 'spectator' ? html`<div class="sub cin">Spectators can read the chat but not write in it.</div>` : html`<form class="cin" data-form="chat"><label class="sr" for="chat-in">Message</label><input id="chat-in" name="text" maxlength="500" autocomplete="off" placeholder="Message, /w name text, or /r 2d6+3" data-testid="chat-input"><button type="submit" class="ib gold" ${named('Send')}>${icon('send')}</button></form>`}</div>`;
}
function bodyOf(k, sc, z) {
  if (k === 'tools') return railHtml();
  if (k === 'order') return html`${ribbonHtml(sc)}${winBody('order', ctxFor)}`;
  if (k === 'chat') return chatBody();
  if (k === 'quick') return quickHtml();
  if (k === 'party') return partyHtml();
  if (k === 'scenes') return scenesHtml(sc);
  if (k === 'zoom') return sc ? hudHtml(ui, role(), z) : html`<div class="sub">No scene to zoom.</div>`;
  if (k === 'units') return unitsBody(ctxFor);
  if (k === 'comp') return compBody(ctxFor);
  if (k === 'journal') return journalBody(ctxFor);
  if (k === 'gmj') return gmjBody(ctxFor);
  if (k === 'rules') return rulesBody(ctxFor);
  if (k === 'insp') return inspBody();
  if (k === 'exp') return expBody();
  return winBody(k, ctxFor);
}
// ---------------------------------------------------------------- one panel
function winHtml(k, sc, z) {
  const w = ui.wins[k], rc = ui.rects[k] || { x: 10, y: 10, w: 300, h: 200 }, sheet = sheetMode(), name = PANEL_NAMES[k];
  const blocked = ui.blocked === k, still = ui.lock || w.pin, narrow = !sheet && rc.w < 150;
  return html`<section class="win p-${k} ${w.min ? 'min' : ''} ${narrow ? 'nw' : ''} ${still ? 'still' : ''}" aria-label="${name}" data-key="win-${k}" data-win="${k}" data-testid="win-${k}" style="${sheet ? '' : `left:${rc.x}px;top:${rc.y}px;width:${rc.w}px;height:${w.min ? 'auto' : rc.h + 'px'};z-index:${30 + (w.z || 0)}`}">
    <div class="wh" data-ptr="winmove" data-w="${k}" title="${name}"><b>${name}</b><span class="grow"></span>
      ${ui.lock ? '' : html`<button type="button" class="ib sm xs cl" data-act="wpin" data-w="${k}" aria-pressed="${!!w.pin}" ${named(w.pin ? `Unpin ${name}` : `Pin ${name} in place`)}>${icon(w.pin ? 'unpin' : 'pin')}</button>`}
      ${POPPABLE.includes(k) ? html`<button type="button" class="ib sm xs cl" data-popout data-act="popout" data-w="${k}" aria-label="New window: ${name}" title="Open in a new browser window" data-tip="New window: ${name}">${icon('newwindow')}</button>` : ''}
      <button type="button" class="ib sm xs cl" data-act="wmin" data-w="${k}" aria-label="${w.min ? 'Expand' : 'Collapse'} ${name}" aria-expanded="${!w.min}" title="${w.min ? 'Expand' : 'Collapse to the title bar'}" data-tip="${w.min ? 'Expand' : 'Collapse'} ${name}">${icon(w.min ? 'expand' : 'collapse')}</button>
      <button type="button" class="ib sm xs" data-act="wclose" data-w="${k}" aria-label="Close ${name}" title="Close (reopen it from Tools or Table settings)" data-tip="Close ${name}">${icon('close')}</button></div>
    ${blocked ? html`<div class="note" role="alert">Your browser blocked the new window. Allow pop-ups for this site and try again, or keep ${name} in this window. <button type="button" class="pill sm" data-act="keephere" data-w="${k}">Keep it here</button></div>` : ''}
    ${w.min ? '' : html`<div class="wb">${bodyOf(k, sc, z)}</div>`}
    ${sheet || w.min || still ? '' : html`${['n', 's', 'e', 'w', 'ne', 'nw', 'sw'].map((e) => html`<span class="rz rz-${e}" data-ptr="winsize" data-w="${k}" data-e="${e}" aria-hidden="true"></span>`)}<button type="button" class="rz rz-se" data-ptr="winsize" data-w="${k}" data-e="se" aria-label="Resize ${name}: drag, or use the arrow keys" title="Drag to resize. Double-click for the normal size." data-testid="rz-${k}"></button>`}</section>`;
}
// ---------------------------------------------------------------- the screen
export function view() {
  const s = snap(), sc = activeScene(), r = role();
  const W = sc ? dimsOf(sc).W : 1, H = sc ? dimsOf(sc).H : 1, k = ui.zoom === 'fit' ? ui.fitK : ui.zoom;
  const open = shown(r);
  // v0.5.5 planner: the expedition map stands where the scene map does; the scene tester draws the scene as one player is sent it
  const onMap = planning() && plan().view === 'map', T = testing(), tsc = T ? { ...T.scene, zones: [] } : null;
  return html`<a class="skip" href="#stage" data-testid="skip-link">Skip to the map</a>
    <div class="tapp ${lookClass(ui)}" style="${lookStyle(ui)}" data-role="${r}" data-tool="${ui.tool}" data-chat="${ui.wins.chat.open ? 'open' : 'closed'}">
    ${headHtml()}
    <main class="tmain" id="tmain">
      <div class="stage" id="stage" tabindex="-1">${turnAnnounce(sc)}
        <div class="mapwrap" id="mapwrap">
          ${s.session === 'paused' ? html`<div class="tbanner" role="status">The session is paused. Tokens are locked until the GM resumes.</div>` : s.session === 'off' ? html`<div class="tbanner" role="status">${r === 'gm' ? 'No session running. Start the session when your players are ready.' : 'The GM has not started the session. You can look around and read the chat.'} <a href="index.html#/room/${GE}">Back to the game table lobby</a></div>` : ''}
          <div class="mapscroll" id="${onMap ? 'expscroll' : 'mapscroll'}" tabindex="0" aria-label="${onMap ? 'Expedition map' : `Map${sc ? ': ' + sc.name : ''}`}">
            ${onMap ? expBoard() : sc ? html`<div class="mapfit" style="width:${Math.round(W * k)}px;height:${Math.round(H * k)}px"><div class="mapscale" style="width:${W}px;height:${H}px;transform:scale(${k})">${mapHtml(tsc || sc, { props: propsLayer(tsc || sc, { role: tsc ? 'player' : r }), myChar: tsc ? T.as : s.me.characterId, role: tsc ? 'player' : r, userId: s.me.userId, session: s.session, tool: ui.tool, sel: ui.sel, init: store.st.init[sc.id], snapTokens: ui.snap.tokens, stillBg: !!(ui.look && ui.look.stillBg) })}</div></div>` : html`<div class="sub pad">${r === 'gm' ? 'This game has no scenes yet. Open GM controls and add one.' : 'The GM has not put a scene on the table yet.'}</div>`}
          </div>
          ${ui.hint && HINTS[ui.tool] && r !== 'spectator' ? html`<div class="hint" role="note"><span>${HINTS[ui.tool]}${ui.tool === 'select' ? '' : ' Hold Space and drag to pan.'}</span><button type="button" class="ib sm xs" data-act="hint" aria-label="Hide hint" data-tip="Hide hint">${icon('close')}</button></div>` : ''}
          ${planning() && !onMap ? planBar() : ''}${onMap ? '' : fogOptions()}
          ${open.map((x) => winHtml(x, sc, k))}
          ${diceMenu(ctxFor)}${settingsMenu(ctxFor)}
        </div>
      </div>
    </main></div>`;
}
