// table/index.js: the game table's server routes, one module per topic. shared(app) builds the helpers once; each module then registers its routes.
import { shared } from './shared.js';
import { mount as scenes } from './scenes.js';
import { mount as tokens } from './tokens.js';
import { mount as initiative } from './initiative.js';
import { mount as chat } from './chat.js';
import { mount as characters } from './characters.js';
import { mount as loot } from './loot.js';
import { mount as layouts } from './layouts.js';
import { mount as compendium } from './compendium.js';
import { mount as actions } from './actions.js';
import { mount as props } from './props.js';
import { mount as links } from './links.js';
import { mount as expedition } from './expedition.js';

export * from './shared.js';
export function register(app) {
  const S = shared(app);
  for (const mount of [scenes, tokens, initiative, chat, characters, loot, layouts, compendium, actions, props, links, expedition]) mount(app, S);
}
