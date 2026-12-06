import { html, toast, empty, confirmDialog } from '../ui.js';
import { api } from '../api.js';
import { pageTitle } from '../components.js';
import { navigate } from '../router.js';
import { snd } from '../sound.js';

import { icon, named, fileBtn } from '../symbols.js';
export function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export const classLine = (c) => (c.classes || []).map((k) => k[0] + ' ' + k[1]).join(', ') || 'No class yet';

/** Say why an import failed. The server's own sentence is kept ("This file is version 2..."); a bare "fields are not valid" gets the first field named, so it can be reported. */
export function importProblem(e) {
  if (e instanceof SyntaxError) return 'That file is not a character export.';
  if (e && e.name === 'ApiError' && e.invalid) {
    const f = e.fields && e.fields[0];
    if (f && /^Some fields are not valid/.test(e.message)) return `That file could not be read as a character export (${f.field} ${f.message}).`;
  }
  return (e && e.message) || 'Something went wrong. Try again.';
}

export default function characters(ctx) {
  let list = [], err = '';
  async function importFile(file) {
    err = '';
    try {
      if (file.size > 1024 * 1024) throw new Error('That file is too large. The limit is 1 MB.');
      const j = JSON.parse(await file.text());
      const r = await api.post('/api/characters/import', { file: j });
      snd.confirm(); toast(r.created ? `Imported ${r.character.name}.` : `Updated ${r.character.name} from the file.`);
      await ctx.reload();
    } catch (e) {
      snd.error();
      err = importProblem(e);
      ctx.update();
    }
  }
  return {
    title: 'Characters',
    async load() { list = (await api.get('/api/characters')).characters || []; },
    tiles() {
      return [
        { id: 'characters:title', req: true, span: 12, html: pageTitle('Characters', 'Your characters', '', html`${fileBtn('imp', 'Import from the official builder', { accept: '.aschar,.json,application/json', cls: 'pill', data: 'data-change="import"', testid: 'import-character' })}<button type="button" class="ib gold" data-act="create" data-testid="create-character" ${named("Create a character")}>${icon("plus")}</button>`) },
        { id: 'characters:list', req: true, span: 12, html: html`${err ? html`<div class="note bad" role="alert" data-testid="import-error">${err} The file must be the .aschar export from the official character builder.</div>` : ''}<div class="grid" data-testid="character-list">${list.map((x) => html`<div class="card" data-key="${x.id}"><h2>${x.name}${x.lifeStatus === 'dead' ? html` <span class="chip b" data-testid="fallen-badge">Fallen</span>` : ''}</h2><div class="sub">${x.line || 'No race yet'} · ${classLine(x)}</div><div class="sub">HP ${x.derived.HP} · Mana ${x.derived.Mana} · RP ${x.derived.RP}</div><div class="sub">${x.src}</div><div class="row"><a class="ib sm gold" href="#/sheet/${x.id}" data-testid="open-sheet" ${named("Open full sheet")}>${icon("character")}</a><button type="button" class="ib sm" data-act="export" data-id="${x.id}" ${named("Download export")}>${icon("download")}</button><button type="button" class="ib sm danger" data-act="del" data-id="${x.id}" data-name="${x.name}" ${named("Delete")}>${icon("trash")}</button></div></div>`)}${list.length ? '' : empty('You have no characters yet. Import one from the official builder or create one here.')}</div><div class="note">Import reads the real .aschar file from the official builder. Importing the same character again updates it instead of making a copy.</div>` },
      ];
    },
    events: {
      click: {
        create() { navigate('/create'); },
        async export(el) { try { const d = await api.get('/api/characters/' + api.enc(el.dataset.id) + '/export'); download((d.character && d.character.name || 'character').replace(/[^a-z0-9]+/gi, '-') + '.aschar', JSON.stringify(d, null, 2)); toast('Export downloaded.'); } catch (e) { toast(e.message, 'error'); } },
        async del(el) { if (await confirmDialog({ title: `Delete ${el.dataset.name}?`, text: 'This removes the character from your account and from any game roster. It cannot be undone. Download an export first if you want a copy.', yes: 'Delete character', no: 'Keep character', danger: true })) { try { await api.del('/api/characters/' + api.enc(el.dataset.id)); toast('Character deleted.'); ctx.reload(); } catch (e) { toast(e.message, 'error'); } } },
      },
      change: { import(el) { const f = el.files[0]; el.value = ''; if (f) importFile(f); } },
    },
  };
}
