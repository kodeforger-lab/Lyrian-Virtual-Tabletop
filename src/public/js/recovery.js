// v0.5.21: the recovery code is shown once, right after the account is made or the password is reset, and whenever its owner asks for a
// new one. The site sends no email, so this code (or a reset code from staff) is the only way back in after a forgotten password.
import { html, dialog, toast } from './ui.js';
import { icon, named } from './symbols.js';

/** Shows the code and resolves when the person closes the box. */
export function showRecoveryCode(code, { title = 'Save your recovery code' } = {}) {
  return new Promise((resolve) => {
    dialog({
      title, testid: 'recovery-dialog', modalOnly: true, onClose: () => resolve(),
      body: html`<p>If you forget your password, this code and your name let you choose a new one. The site cannot email you, so keep the code somewhere safe: a password manager, or on paper.</p>
        <p class="recovery-code" data-testid="recovery-code">${code}</p>
        <p class="sub">It is shown only this once. Using it, or making a new one on your Account page, replaces it.</p>
        <div class="row"><button type="button" class="ib" data-act="copy" data-testid="recovery-copy" ${named('Copy the code')}>${icon('copy')}</button><button type="button" class="ib gold" data-act="close" data-testid="recovery-done" ${named('I have saved it')}>${icon('check')}</button></div>`,
      events: { click: { async copy() { try { await navigator.clipboard.writeText(code); toast('Copied.'); } catch { toast('Could not copy. Select the code and copy it by hand.', 'error'); } } } },
    });
  });
}
