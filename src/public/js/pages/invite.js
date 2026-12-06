import { html, toast } from '../ui.js';
import { api } from '../api.js';
import { signedIn } from '../state.js';
import { navigate } from '../router.js';
import { snd } from '../sound.js';

export default function invite(ctx) {
  const code = ctx.route.params.code;
  let err = null, joined = null;
  return {
    title: 'Invitation',
    // In the web editor's preview nothing is joined: staff see the card a signed-out visitor gets.
    async load() { if (signedIn() && !ctx.route.query.preview) { try { joined = await api.joinByCode(code); navigate('/room/' + encodeURIComponent(joined.game.id), { replace: true }); } catch (e) { err = e; } } },
    tiles() {
      if (!signedIn() || ctx.route.query.preview) return [{ id: 'invite:signin', span: 6, label: 'Invitation: sign in to accept', html: html`<div class="card hi"><h1 data-testid="page-title" tabindex="-1">You have been invited to a game</h1><div class="sub">Sign in to accept the invitation <code>${code}</code>.</div><div class="row"><button type="button" class="pill gold" data-act="menu" data-v="acct">Sign in</button></div></div>` }];
      return [{ id: 'invite:result', span: 6, label: 'Invitation: joining or failed', html: html`<div class="card ${err ? 'err' : ''}"><h1 data-testid="page-title" tabindex="-1">${err ? 'That invitation did not work' : 'Joining'}</h1><div class="sub">${err ? (err.status === 404 ? 'The invitation link was not found or the GM has cancelled it.' : err.message) : 'One moment.'}</div><div class="row"><a class="pill" href="#/games">Find a table</a></div></div>` }];
    },
  };
}
