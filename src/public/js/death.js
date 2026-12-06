// death.js: confirming a character's permanent death (v0.3.5). It can never be undone, so the person must type the character's
// exact name. The server checks the name and who is asking; this dialog only collects it.
import { html, dialog, toast } from './ui.js';
import { api } from './api.js';

/** o: { id, name, gameId? }. Resolves true when the death was recorded. */
export function confirmDeathDialog(o) {
  return new Promise((resolve) => {
    let done = false;
    const d = dialog({
      title: `Confirm the death of ${o.name}?`, testid: 'death-dialog',
      body: html`<p>This is permanent. ${o.name} becomes Fallen: the sheet can still be read but never changed, the character leaves the table, and its player can choose another character. Nobody can undo this, including staff.</p>
        <form class="f" data-form="die"><label class="f" for="die-name">Type the character's name to confirm<input id="die-name" name="confirmName" autocomplete="off" required data-testid="death-name"></label>
        <label class="f" for="die-cause">How it happened (optional, shown on the memorial)<input id="die-cause" name="cause" maxlength="200" data-testid="death-cause"></label>
        <div class="row"><button type="button" class="pill" data-act="close" data-testid="death-cancel">Keep ${o.name} alive</button><button type="submit" class="pill danger" data-testid="death-confirm">Confirm death</button></div></form>`,
      events: { submit: { async die(f) {
        const fd = new FormData(f); const body = { confirmName: String(fd.get('confirmName') || ''), cause: String(fd.get('cause') || '').trim() };
        if (!body.cause) delete body.cause;
        try { await api.post(o.gameId ? `/api/games/${encodeURIComponent(o.gameId)}/table/characters/${encodeURIComponent(o.id)}/confirm-death` : `/api/characters/${encodeURIComponent(o.id)}/confirm-death`, body); done = true; toast(`${o.name} has fallen.`); d.close(true); }
        catch (e) { toast(e.message, 'error'); }
      } } },
      onClose: () => resolve(done),
    });
  });
}
