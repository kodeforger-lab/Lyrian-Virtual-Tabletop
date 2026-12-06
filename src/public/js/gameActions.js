// gameActions.js: click handlers for game listings, shared by Home, Games and tiles.
import { api } from './api.js';
import { toast } from './ui.js';
import { navigate } from './router.js';
import { snd } from './sound.js';
import { signedIn } from './state.js';

export function gameClicks(reload) {
  return {
    async enter(el) {
      if (!signedIn()) { toast('Sign in to join a game. You can keep browsing as a guest.'); document.querySelector('[data-testid="signin-button"]')?.click(); return; }
      const id = el.dataset.id;
      try {
        if (!el.dataset.spec && el.dataset.join) await api.joinGame(id);
        navigate('/room/' + encodeURIComponent(id));
      } catch (e) { snd.error(); toast(e.message, 'error'); reload && reload(); }
    },
    async spectate(el) {
      if (!signedIn()) { toast('Spectators must sign in first.'); return; }
      try { await api.spectate(el.dataset.id); snd.confirm(); toast('Spectate request sent to the GM.'); reload && reload(); } catch (e) { snd.error(); toast(e.message, 'error'); }
    },
  };
}
