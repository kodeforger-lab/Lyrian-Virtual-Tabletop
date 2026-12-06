// staff/world.js (v0.4.0): World › World map editor, Admins only. Separate from the Web editor.
// An overview of the world and each regional map; the editing itself happens on the map page (#/worldmap), which opens in edit mode for Admins.
import { html, empty, api } from './common.js';
import { icon, named } from '../symbols.js';

export function world(S) {
  let d = null;
  return {
    async load() { d = await api.get('/api/world-map'); },
    view() {
      const regs = d.regions || [];
      const lm = regs.reduce((n, r) => n + (r.landmarks || []).length, 0);
      const hidden = regs.reduce((n, r) => n + (r.landmarks || []).filter((l) => l.hidden).length, 0);
      return html`<div class="sub">Edit the world map and each regional map: pictures, fog, regions, and points of interest with their flags (players may pick, expedition, hidden). Brush size and shape are in the fog tools.</div>
        <div class="row" style="flex-wrap:wrap"><span class="chip">${regs.length} regions</span><span class="chip">${lm} points of interest</span><span class="chip">${hidden} hidden</span><span class="chip">${(d.characters || []).length} characters placed</span><span class="grow"></span><a class="ib gold" href="#/worldmap" data-testid="open-worldmap" ${named('Open the world map editor')}>${icon('edit')}</a></div>
        <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(230px,1fr))">${regs.map((r) => html`<div class="cx-box" data-key="${r.id}"><div class="row"><b class="grow">${r.name}</b><a class="ib sm" href="#/worldmap/${r.slug}" ${named(`Edit ${r.name}`)}>${icon('edit')}</a></div><span class="sub">${(r.landmarks || []).length} points of interest${(r.landmarks || []).some((l) => l.hidden) ? ` · ${(r.landmarks || []).filter((l) => l.hidden).length} hidden` : ''}${(r.landmarks || []).some((l) => l.expedition) ? ` · ${(r.landmarks || []).filter((l) => l.expedition).length} expedition` : ''}</span></div>`)}</div>${regs.length ? '' : empty('No regions yet. Open the editor to add one.')}`;
    },
    events: {},
  };
}
