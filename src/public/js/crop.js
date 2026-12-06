// crop.js: pick a picture, frame it to the target shape in the browser, upload the framed result.
// Decision: the picture is cropped to a canvas here and the framed JPEG is uploaded (x/y/z stay 50/50/100) so every place that
// shows it can use plain "cover". Framing uses three sliders (always keyboard reachable) plus pointer dragging on the preview.
import { OUT_W, PICK_MAX, UPLOAD_MAX, mb } from './rules/uploads.js';
import { html, dialog, toast, esc } from './ui.js';
import { api } from './api.js';
import { snd } from './sound.js';

import { icon, named } from './symbols.js';
const MB = 1024 * 1024;
const loadImg = (file) => new Promise((res, rej) => { const u = URL.createObjectURL(file); const im = new Image(); im.onload = () => res({ im, u }); im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('That file could not be read as a picture. Use a PNG, JPEG, WebP or GIF.')); }; im.src = u; });

/**
 * @param file File picked by the user
 * @param o { title, ratio (w/h), outW, purpose, maxBytes, minW, minH, alt, hint }
 * @returns Promise<{assetId,url,x,y,z,nw,nh,alt}|null>
 */
export async function cropUpload(file, o) {
  // v0.5.11: room for a 4K picture everywhere (rules/uploads.js). A caller may ask for less; nobody gets a picture made larger than it was drawn.
  const o2 = { title: 'Frame the picture', outW: OUT_W, minW: 0, minH: 0, alt: '', purpose: 'banner', ...o }; if (!o2.maxBytes) o2.maxBytes = UPLOAD_MAX[o2.purpose] || 2 * MB;
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { toast('Use a PNG, JPEG, WebP or GIF picture. SVG is not accepted.', 'error'); return null; }
  if (file.size > PICK_MAX) { toast(`That picture is very large. Pick one under ${mb(PICK_MAX)} MB.`, 'error'); return null; }
  let im, u;
  try { ({ im, u } = await loadImg(file)); } catch (e) { toast(e.message, 'error'); return null; }
  const nw = im.naturalWidth, nh = im.naturalHeight;
  const small = nw < o2.minW || nh < o2.minH;
  // v0.5.13: a caller that names no shape gets the picture's own. Without this the tile settings' picture upload could never finish (K-59).
  if (!(o2.ratio > 0)) o2.ratio = Math.min(4, Math.max(0.25, nw / Math.max(1, nh)));
  o2.outW = Math.round(Math.min(o2.outW, Math.max(o2.minW || 0, nw, 320)));   // stored at the picture's own width, up to 4K
  const outH = Math.round(o2.outW / o2.ratio);
  let px = 50, py = 50, zoom = 100, alt = o2.alt, busy = false, msg = '';
  const PW = 480, PH = Math.round(PW / o2.ratio);
  const draw = (cv) => {
    if (!cv) return; const c = cv.getContext('2d'); cv.width = PW; cv.height = PH; paint(c, PW, PH);
  };
  function paint(c, w, h) {
    const cover = Math.max(w / nw, h / nh) * (zoom / 100), dw = nw * cover, dh = nh * cover;
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    c.drawImage(im, (w - dw) * (px / 100), (h - dh) * (py / 100), dw, dh);
  }
  const body = () => html`<form data-form="crop" data-testid="crop-form">
    ${small ? html`<div class="note bad" role="alert">This picture is ${nw} × ${nh}. It should be at least ${o2.minW} × ${o2.minH} to look sharp. You can still use it.</div>` : ''}
    ${o2.hint ? html`<div class="sub">${o2.hint}</div>` : ''}
    <canvas id="crop-cv" data-ptr="crop" style="width:100%;max-width:${PW}px;aspect-ratio:${o2.ratio};border:1px solid var(--line-strong);border-radius:6px;touch-action:none;cursor:grab" role="img" aria-label="Preview of the framed picture. Drag to move it."></canvas>
    <label class="f" for="cr-x">Move left or right<input type="range" id="cr-x" min="0" max="100" value="${px}" data-input="cx"></label>
    <label class="f" for="cr-y">Move up or down<input type="range" id="cr-y" min="0" max="100" value="${py}" data-input="cy"></label>
    <label class="f" for="cr-z">Zoom<input type="range" id="cr-z" min="100" max="300" value="${zoom}" data-input="cz"></label>
    <label class="f" for="cr-alt">Describe the picture for screen readers<input type="text" id="cr-alt" maxlength="140" value="${alt}" data-input="calt"></label>
    <div class="row"><button type="button" class="ib" data-act="close" ${named("Cancel")}>${icon("close")}</button><button type="button" class="ib" data-act="creset" ${named("Reset framing")}>${icon("reset")}</button><button type="submit" class="ib gold" ${busy ? 'disabled' : ''} data-testid="crop-save" ${named(busy ? 'Uploading' : 'Use this picture')}>${icon('check')}</button></div>
    <div class="sub" role="status">${msg}</div></form>`;
  return new Promise((resolve) => {
    let out = null;
    const redraw = () => draw(d.el.querySelector('#crop-cv'));
    const d = dialog({
      title: o2.title, wide: true, testid: 'crop-dialog', modalOnly: true, body: body(),
      onClose: () => { URL.revokeObjectURL(u); resolve(out); },
      events: {
        click: { creset() { px = 50; py = 50; zoom = 100; d.update(body()); redraw(); } },
        input: { cx(el) { px = +el.value; redraw(); }, cy(el) { py = +el.value; redraw(); }, cz(el) { zoom = +el.value; redraw(); }, calt(el) { alt = el.value; } },
        submit: {
          async crop() {
            if (busy) return; busy = true; msg = ''; d.update(body()); redraw();
            try {
              const cv = document.createElement('canvas'); let w = o2.outW, h = outH, q = 0.9, blob;
              for (let i = 0; i < (o2.type === 'image/png' ? 10 : 6); i++) {
                cv.width = w; cv.height = h; paint(cv.getContext('2d'), w, h);
                // o.type 'image/png' keeps the picture exact (the world map needs that: the server paints fog into PNG pictures). PNG has no
                // quality setting, so a picture that is too big is made smaller instead.
                blob = await new Promise((r) => cv.toBlob(r, o2.type || 'image/jpeg', q));
                if (blob && blob.size <= o2.maxBytes) break;
                if (o2.type === 'image/png') { w = Math.round(w * 0.85); h = Math.round(h * 0.85); continue; }
                q -= 0.1; if (q < 0.5) { q = 0.8; w = Math.round(w * 0.8); h = Math.round(h * 0.8); }
              }
              if (!blob || blob.size > o2.maxBytes) throw new Error(`That picture is still over ${Math.round(o2.maxBytes / MB)} MB after framing. Try a smaller picture.`);
              const r = await api.upload(o2.purpose, blob);
              out = { assetId: r.asset.id, url: r.asset.url, x: 50, y: 50, z: 100, nw: r.asset.w || w, nh: r.asset.h || h, alt: alt.trim() };
              snd.confirm(); d.close(out);
            } catch (e) { busy = false; msg = e.message; snd.error(); d.update(body()); redraw(); }
          },
        },
      },
    });
    redraw();
    // drag to pan: pointer movement shifts the focal sliders in proportion to the visible overflow
    const cv = d.el.querySelector('#crop-cv'); let drag = null;
    d.el.addEventListener('pointerdown', (e) => { if (e.target !== d.el.querySelector('#crop-cv')) return; drag = { x: e.clientX, y: e.clientY, px, py }; e.target.setPointerCapture(e.pointerId); e.target.style.cursor = 'grabbing'; });
    d.el.addEventListener('pointermove', (e) => {
      if (!drag) return; const k = Math.max(PW / nw, PH / nh) * (zoom / 100), ox = nw * k - PW, oy = nh * k - PH;
      const r = e.target.getBoundingClientRect(), sc = PW / r.width;
      if (ox > 0) px = Math.min(100, Math.max(0, drag.px - ((e.clientX - drag.x) * sc / ox) * 100));
      if (oy > 0) py = Math.min(100, Math.max(0, drag.py - ((e.clientY - drag.y) * sc / oy) * 100));
      d.el.querySelector('#cr-x').value = px; d.el.querySelector('#cr-y').value = py; redraw();
    });
    const end = (e) => { drag = null; const c = d.el.querySelector('#crop-cv'); if (c) c.style.cursor = 'grab'; };
    d.el.addEventListener('pointerup', end); d.el.addEventListener('pointercancel', end);
  });
}
