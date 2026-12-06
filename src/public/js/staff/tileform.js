// staff/tileform.js (v0.3.11): the web editor's Add tile drawer and tile settings form.
// Step 1 (new tiles): a searchable grid of every tile, grouped, each with its starting width. Staff-only tiles appear only when the
// page being edited is the Staff area. Step 2: the settings each tile needs (see the `f` list on each type in tiles.js / tiles2.js).
import { html, api, fld } from './common.js';
import { toast, dialog } from '../ui.js';
import { TYPES, AUD, STY } from '../tiles.js';
import { cropUpload } from '../crop.js';
import { icon, named, fileBtn } from '../symbols.js';
import { videoOf, embedOf } from '../tilemedia.js';
import { toLocalInput, fromLocalInput } from './common.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const GROUP_ORDER = ['Content', 'Layout and media', 'Lyrian', 'For players', 'Support', 'Live data', 'Community and site', 'Staff'];
const FIELD = { body: 'Text', items: 'Lines', asset: 'Picture', url: 'Address', date: 'Date and time', pick: 'Choose', flag: 'On', line: 'Short line' };

/** Opens the drawer (t0 without a type) or the settings of an existing tile. onSave(record, isNew). */
export function tileForm(t0, { pageKey, onSave }) {
  const isNew = !t0.id; let t = clone(t0); let q = ''; let step = t.type ? 2 : 1; let busy = false;
  const T = () => TYPES[t.type];
  const offered = () => Object.entries(TYPES).filter(([, x]) => !x.staffOnly || pageKey === 'staff');
  const groups = () => [...new Set(GROUP_ORDER.concat(offered().map(([, x]) => x.g)))];
  const hit = (x) => !q || (x.l + ' ' + x.d + ' ' + x.g).toLowerCase().includes(q);

  const picker = () => html`<div class="tpick" data-testid="tile-picker">
    <label class="f" for="tp-q">Search tiles<input id="tp-q" type="search" data-input="tpq" value="${q}" placeholder="Name or purpose" autofocus></label>
    ${groups().map((g) => { const list = offered().filter(([, x]) => x.g === g && hit(x)); return list.length ? html`<h3 class="tpick-g">${g}</h3><div class="tpick-grid">${list.map(([k, x]) => html`<button type="button" class="tpick-c" data-act="tpick" data-k="${k}" data-testid="pick-${k}"><span class="row"><b class="grow">${x.l}</b><span class="chip">${x.w === 12 ? 'full width' : 'span ' + x.w}</span></span><span class="sub">${x.d}</span></button>`)}</div>` : ''; })}
    ${offered().some(([, x]) => hit(x)) ? '' : html`<div class="sub">No tile matches "${q}".</div>`}
  </div>`;

  const label = (k) => (T().fl && T().fl[k]) || FIELD[k];
  const pic = () => (t.cfg.asset ? html`<div class="row"><div class="secthumb" style="background-image:url('/api/assets/${t.cfg.asset}')"></div><button type="button" class="ib sm" data-act="tfnoasset" ${named('Remove the file')}>${icon('trash')}</button></div>` : '');
  const field = (k) => {
    const c = t.cfg;
    if (k === 'body') return fld(label(k), 'tf-b', html`<textarea id="tf-b" name="body" rows="4" maxlength="4000">${c.body || ''}</textarea>`);
    if (k === 'items') return fld(label(k), 'tf-i', html`<textarea id="tf-i" name="items" rows="6" maxlength="4000">${c.items || ''}</textarea>`, T().h ? 'One per line: ' + T().h : '');
    if (k === 'line') return fld(label(k), 'tf-l', html`<input id="tf-l" name="line" maxlength="200" value="${c.line || ''}">`);
    if (k === 'url') return fld(label(k), 'tf-u', html`<input id="tf-u" name="url" type="url" maxlength="300" value="${c.url || ''}" placeholder="https://">`, t.type === 'video' ? 'YouTube or Vimeo only.' : t.type === 'embed' ? 'https://twitch.tv/channel or https://discord.com/widget?id=...' : '');
    if (k === 'date') return fld(label(k), 'tf-d', html`<input id="tf-d" name="date" type="datetime-local" value="${toLocalInput(c.date)}">`);
    if (k === 'flag') return html`<label class="opt" for="tf-f"><input type="checkbox" id="tf-f" name="flag" ${c.flag ? 'checked' : ''}><span>${label(k)}</span></label>`;
    if (k === 'pick') return T().opts ? fld(label(k), 'tf-p', html`<select id="tf-p" name="pick">${Object.entries(T().opts).map(([v, l]) => html`<option value="${v}" ${c.pick === v ? 'selected' : ''}>${l}</option>`)}</select>`) : fld(label(k), 'tf-p', html`<input id="tf-p" name="pick" maxlength="80" value="${c.pick || ''}">`);
    if (k === 'asset') {
      const audio = t.type === 'audio';
      return html`<div class="f"><span>${label(k)}</span>${pic()}${fileBtn('tf-a', audio ? 'Upload a sound file (MP3, Ogg or WAV, up to 4.9 MB)' : 'Upload a picture', { cls: 'pill sm', data: 'data-change="tfasset"', accept: audio ? 'audio/mpeg,audio/ogg,audio/wav' : 'image/png,image/jpeg,image/webp,image/gif' })}</div>`;
    }
    return '';
  };
  const upLine = () => (T().upLine ? html`<div class="row">${fileBtn('tf-up', 'Add a picture to the lines', { cls: 'pill sm', data: 'data-change="tfline"', accept: 'image/png,image/jpeg,image/webp,image/gif' })}<span class="sub">Each picture adds a line you can then edit.</span></div>` : '');

  const form = () => html`<form data-form="tile" data-testid="tile-form">
    ${isNew ? html`<div class="row"><button type="button" class="ib sm" data-act="tpback" ${named('Choose another kind of tile')}>${icon('back')}</button><span class="sub"><b>${T().l}</b>: ${T().d}</span></div>` : html`<div class="sub">${T().l}: ${T().d}</div>`}
    ${fld('Title', 'tf-t', html`<input id="tf-t" name="title" required maxlength="80" value="${t.title}">`, T().noHead ? 'Screen readers announce it; the tile draws its own heading.' : '')}
    <div class="row">${fld('Look', 'tf-s', html`<select id="tf-s" name="style">${Object.entries(STY).map(([k, l]) => html`<option value="${k}" ${t.style === k ? 'selected' : ''}>${l}</option>`)}</select>`)}${fld('Who sees it', 'tf-au', html`<select id="tf-au" name="aud">${Object.entries(AUD).filter(([k]) => k !== 'staff' || pageKey === 'staff').map(([k, l]) => html`<option value="${k}" ${t.aud === k ? 'selected' : ''}>${l}</option>`)}</select>`)}${fld('Width (3 to 12)', 'tf-w', html`<input type="number" id="tf-w" name="span" min="3" max="12" value="${t.span || T().w}" style="width:90px">`)}</div>
    ${(T().f || []).map(field)}${(T().f || []).includes('items') ? upLine() : ''}
    <div class="row"><button type="button" class="ib" data-act="close" ${named('Cancel')}>${icon('close')}</button><button type="submit" class="ib gold" data-testid="tile-save" ${busy ? 'disabled' : ''} ${named(isNew ? 'Add tile' : 'Save tile')}>${icon(isNew ? 'plus' : 'save')}</button></div></form>`;

  const draw = () => (step === 1 ? picker() : form());
  // Keep what was typed when the form redraws after an upload.
  const keep = () => { const f = d.el.querySelector('form[data-form="tile"]'); if (!f) return; const x = new FormData(f); t.title = String(x.get('title') || t.title); t.style = x.get('style') || t.style; t.aud = x.get('aud') || t.aud; for (const k of ['body', 'items', 'line', 'url', 'pick']) if (x.has(k)) t.cfg[k] = String(x.get(k)); if (x.has('date')) t.cfg.date = fromLocalInput(x.get('date')); if ((T().f || []).includes('flag')) t.cfg.flag = x.get('flag') === 'on'; };
  async function upload(file, audio) {
    if (audio) { if (!/^audio\/(mpeg|ogg|wav|x-wav)$/.test(file.type)) { toast('Use an MP3, Ogg or WAV sound file.', 'error'); return null; } if (file.size > 4.9 * 1024 * 1024) { toast('That sound file is over 4.9 MB.', 'error'); return null; } return (await api.upload('audio', file)).asset.id; }
    const r = await cropUpload(file, { title: 'Frame the picture', purpose: 'block', alt: '' });
    return r ? r.assetId : null;
  }

  const d = dialog({ title: isNew ? 'Add a tile' : 'Edit tile', wide: true, testid: 'tile-dialog', body: draw(), events: {
    input: { tpq(el) { q = el.value.trim().toLowerCase(); d.update(draw()); const i = d.el.querySelector('#tp-q'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } } },
    click: {
      tpick(el) { const k = el.dataset.k; t = { ...t, type: k, title: t.title && !isNew ? t.title : TYPES[k].l, style: TYPES[k].style || 'card', aud: t.aud || 'all', span: TYPES[k].w, cfg: {} }; step = 2; d.update(draw()); },
      tpback() { step = 1; d.update(draw()); },
      tfnoasset() { keep(); delete t.cfg.asset; d.update(draw()); },
    },
    change: {
      async tfasset(el) { const f = el.files[0]; el.value = ''; if (!f) return; keep(); busy = true; d.update(draw()); try { const id = await upload(f, t.type === 'audio'); if (id) t.cfg.asset = id; } catch (e) { toast(e.message, 'error'); } busy = false; d.update(draw()); },
      async tfline(el) { const f = el.files[0]; el.value = ''; if (!f) return; keep(); busy = true; d.update(draw()); try { const id = await upload(f, false); if (id) t.cfg.items = (t.cfg.items ? t.cfg.items + '\n' : '') + T().upLine(id); } catch (e) { toast(e.message, 'error'); } busy = false; d.update(draw()); },
    },
    submit: {
      tile(f) {
        keep(); const x = new FormData(f); const cfg = {};
        for (const k of T().f || []) { if (k === 'flag') cfg.flag = !!t.cfg.flag; else if (t.cfg[k] !== undefined && t.cfg[k] !== '') cfg[k] = t.cfg[k]; }
        if (t.type === 'video' && cfg.url && !videoOf(cfg.url)) { toast('Use a YouTube or Vimeo address for the video.', 'error'); return; }
        if (t.type === 'embed' && cfg.url && !embedOf(cfg.url)) { toast('Use a Twitch channel or a Discord widget address.', 'error'); return; }
        const rec = { ...t, title: String(x.get('title')).trim(), style: x.get('style'), aud: x.get('aud'), span: Math.min(12, Math.max(3, +x.get('span') || T().w)), cfg };
        d.close(); onSave(rec, isNew);
      },
    },
  } });
  return d;
}
