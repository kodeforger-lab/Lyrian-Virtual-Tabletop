// Default site content, ported from the prototype's sample data. Titles and links only for rules.
export const RULES_URL = 'https://rpg.angelssword.com/game/latest/rulebook';
export const MON_URL = 'https://rpg.angelssword.com/game/latest/monsters/';
export const PATREON_URL = 'https://www.patreon.com/c/angelsswordrpg/membership';

export const PAGE_KEYS = ['home', 'games', 'room', 'setup', 'characters', 'sheet', 'create', 'rulebook', 'compendium', 'friends', 'account', 'staff', 'homebrew', 'help', 'search', 'faq', 'worldmap',
  // v0.5.2: every page is drawn as tiles, so these four have a layout record too
  'signin', 'invite', 'levelup', 'notfound'];
export const PAGE_TITLES = { home: 'Home', games: 'Games', room: 'Game room', setup: 'Table setup', characters: 'Characters', sheet: 'Character sheet', create: 'Create a character', rulebook: 'Rulebook', compendium: 'Compendium', friends: 'Friends', account: 'Account', staff: 'Staff', homebrew: 'Homebrew creator', help: 'Help and support', search: 'Search', faq: 'FAQ', worldmap: 'World map', signin: 'Sign in', invite: 'Invitation', levelup: 'Level up', notfound: 'Page not found' };

export const TILE_TYPES = ['text', 'steps', 'links', 'faq', 'news', 'cta', 'spotlight', 'compendium', 'support', 'lfg', 'schedule', 'handouts', 'opentables', 'mychars', 'storage', 'activity', 'levelup', 'attention', 'pagehealth', 'mediahealth', 'onboard', 'prefs', 'poll', 'safety', 'prep', 'recap', 'campaign', 'handoutlib', 'usedcount', 'featured',
  // v0.3.11 web editor tiles (see docs/TILES.md). onboard, poll and recap above are now drawn by the app too.
  'hero', 'split', 'gallery', 'video', 'features', 'divider', 'tabs', 'toc', 'callout',
  'quote', 'ruleexcerpt', 'mappreview', 'countdown', 'timeline', 'community',
  'columns', 'checklist', 'table', 'announce', 'slider', 'sitesearch', 'panorama', 'audio', 'embed',
  'monster', 'classes', 'region', 'tryroll', 'memorial', 'watch',
  'continue', 'startchar', 'supportus', 'glossary', 'expositions', 'hbshowcase', 'status'];
// v0.3.11 site menu (the sidebar). Staff can reorder, rename and hide these, and add their own pages ("p/<slug>"). The Staff area is not
// in this list: it always shows last, to staff only. Home cannot be hidden.
export const NAV_DEFAULT = [
  { route: 'home', label: 'Home', group: '' }, { route: 'games', label: 'Games', group: 'Play' }, { route: 'characters', label: 'Characters', group: 'Play' },
  { route: 'rulebook', label: 'Rulebook', group: 'Library' }, { route: 'compendium', label: 'Compendium', group: 'Library' }, { route: 'worldmap', label: 'World map', group: 'Library' },
  { route: 'homebrew', label: 'Homebrew', group: 'Library' }, { route: 'friends', label: 'Friends', group: 'Community' }, { route: 'faq', label: 'FAQ', group: 'Community' },
  { route: 'help', label: 'Help and support', group: 'Community' }, { route: 'account', label: 'Account', group: 'Account' },
];
export const NAV_GROUPS = ['', 'Play', 'Library', 'Community', 'Account'];
export const CUSTOM_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

export const SLOTS = [
  { id: 'home-hero', name: 'Home banner', w: 1600, h: 500 },
  { id: 'home-hero-in', name: 'Home banner, signed in', w: 2880, h: 360 },
  { id: 'home-a', name: 'Home feature 1', w: 800, h: 450 },
  { id: 'home-b', name: 'Home feature 2', w: 800, h: 450 },
  { id: 'home-c', name: 'Home feature 3', w: 800, h: 450 },
  { id: 'games-head', name: 'Games header', w: 1600, h: 300 },
  { id: 'rules-head', name: 'Rulebook header', w: 1600, h: 300 },
  { id: 'comp-head', name: 'Compendium header', w: 1600, h: 300 },
];

// v0.5.23: the colour banners and the illustrated ones, from the list the pages share (public/js/rules/banners.js).
export { PRESET_BANNER_IDS as PRESET_BANNERS } from '../public/js/rules/banners.js';

const T = (id, type, title, cfg = {}, o = {}) => ({ id, type, title, style: 'card', aud: 'all', cfg, ...o });

export const DEFAULT_TILES = {
  home: [
    T('th1', 'steps', 'How it works', { items: 'Bring your character | Import the file from the official builder, or create one here.\nJoin or host a game | Browse open tables, or start your own and invite friends.\nPlay | Dice are rolled by the server, so every roll is fair.' }, { span: 12 }),
    T('th2', 'opentables', 'Open tables now'),
    T('th3', 'links', 'Official links', { items: `Official rulebook | ${RULES_URL} | The wording lives on the official page\nMonster entries | ${MON_URL} | Official compendium\nAngel Sword site | https://rpg.angelssword.com | Home of the game\nSupport on Patreon | ${PATREON_URL} | Extra slots and storage` }),
    T('th4', 'news', "What's new", { items: 'Nov 20 | Tiles on every page | Staff can now arrange and hide tiles on any page.\nNov 18 | Display setting | Dark, light or match your device.\nNov 16 | Homebrew creator | Make monsters and NPCs and choose who sees them.' }),
    T('th5', 'lfg', 'Looking for group', { body: 'Find a table or find players. Posts are visible to everyone.' }),
    T('th6', 'spotlight', 'Community spotlight', { body: 'Staff pick a campaign or an accepted homebrew creation to feature here.', items: 'See open tables | #games\nBrowse the compendium | #compendium' }),
    T('th7', 'steps', 'Quick start for GMs', { items: 'Create a game | Name it and choose who can see it.\nSet the table | Banner, seats, and campaign settings in Table setup.\nPlan your scenes | Open the exposition planner and prepare scenes before players join.\nStart the session | Players who marked ready come in automatically.' }, { aud: 'in', span: 6 }),
    T('th8', 'schedule', 'Next sessions', { body: '' }, { aud: 'in' }),
    T('th9', 'activity', 'Recent activity', {}, { aud: 'in' }),
    T('n1', 'onboard', 'Get started', {}, { aud: 'in' }),
    T('n2', 'recap', 'Previously on...', {}, { aud: 'in' }),
    T('n3', 'poll', 'Pick a session time', {}, { aud: 'in' }),
    T('n4', 'featured', 'Featured this week', { items: 'The Sunken Archive | #games | A flooded library campaign looking for players\nMarsh Warden | #compendium | Community monster used at 14 tables\nHomebrew creator | #homebrew | Make a monster or NPC and share it' }),
  ],
  games: [
    T('tg1', 'lfg', 'Looking for group', { body: 'Post here if you want a game or want players.' }),
    T('tg2', 'text', 'Table etiquette and safety', { body: 'Block anyone who makes the table unpleasant, and leave the table if a GM is the problem. Use Help and support to report a bug, a player or GM, or content that should not be listed. GMs control their own tables. Staff can restrict listings and accounts.' }, { style: 'hi' }),
    T('n5', 'campaign', 'Campaign pages'),
  ],
  room: [
    T('tr1', 'schedule', 'Session schedule', { body: '' }),
    T('tr2', 'handouts', 'Handouts', { body: '' }),
    T('tr3', 'text', 'Table rules and safety', { body: "These are the GM's house rules and the reminder that everyone can leave a table and block anyone at any time. Report problems from Help and support." }),
    T('n6', 'safety', 'Table safety'),
    T('n7', 'prep', 'GM prep checklist', {}, { aud: 'gm' }),
    T('n8', 'handoutlib', 'Handouts with reveal', {}, { aud: 'gm' }),
    T('n9', 'recap', 'Session recap', {}, { aud: 'in' }),
  ],
  setup: [
    T('ts1', 'schedule', 'Session schedule', { body: '' }),
    T('ts2', 'handouts', 'Handouts', { body: '' }),
    T('n10', 'campaign', 'Campaign page', {}, { aud: 'in' }),
  ],
  characters: [T('tc1', 'mychars', 'My characters'), T('tc2', 'levelup', 'Level-up ready', {}, { style: 'hi' }), T('tc3', 'storage', 'Storage meter')],
  rulebook: [T('tb1', 'links', 'Read the official rulebook', { items: `Open the rulebook | ${RULES_URL} | Official wording, always current` })],
  compendium: [
    T('tp1', 'compendium', 'Compendium highlights', { items: 'Alpha Wolf\nAlchemic Golem\nAmanita Mushroom\nArcher' }),
    T('tp2', 'text', 'About community entries', { body: 'Entries from players and GMs appear here with a label once staff accept them. Trusted GMs are reviewed first.' }),
    T('n12', 'usedcount', 'Used at tables'),
  ],
  homebrew: [T('tw1', 'spotlight', 'Featured creation', { body: 'Staff can feature an accepted creation here.', items: 'Open the compendium | #compendium' })],
  friends: [T('tf1', 'lfg', 'Find players', { body: 'Looking for a game or for players? Post it here.' })],
  account: [
    T('ta1', 'storage', 'Storage meter'),
    T('ta2', 'links', 'Need help?', { items: `Help and support | #help | FAQ and send staff a request\nSupport on Patreon | ${PATREON_URL} | Extra slots and storage` }),
    T('n11', 'prefs', 'Notification preferences'),
  ],
  staff: [T('tz1', 'attention', 'Needs attention', {}, { aud: 'staff', style: 'hi' }), T('tz2', 'pagehealth', 'Page health', {}, { aud: 'staff' }), T('tz3', 'mediahealth', 'Media slots', {}, { aud: 'staff' })],
  help: [
    T('tq1', 'faq', 'Frequently asked questions', { items: 'How do I get my character in? | Import the .aschar file from the official builder on the Characters page, or create one here.\nWhere is the rulebook? | The rulebook page links to the official rulebook. The wording stays on the official page.\nIs there a cost? | The base storage allowance is free. Patreon only raises the limit, and nothing is deleted when support lapses.\nCan I take a character to another campaign? | Yes. Choose to sync it to your master sheet or keep a separate save. The GM must agree to a shared sheet.\nHow do I leave a table? | Use Leave table in the game room. You will be asked to save your character.' }, { span: 12 }),
    T('tq2', 'support', 'Send staff a request', { body: 'Questions, bugs and feedback go to the staff team. Player or GM and illicit-content reports use the report form on the Games page.' }),
    T('tq3', 'news', "What's new", { items: 'Nov 20 | Tiles on every page | Staff can arrange and hide tiles.\nNov 18 | Display setting | Dark, light or match your device.' }),
    T('tq4', 'links', 'Official links', { items: `Official rulebook | ${RULES_URL}\nMonster entries | ${MON_URL}\nSupport on Patreon | ${PATREON_URL}` }),
    T('tq5', 'text', 'Table rules and safety', { body: "Everyone can block anyone and leave any table. Report a player or GM, or a listing that should not be public, with the report form. Staff see only a private game's listing, never its chat, whispers, journals or GM notes." }, { style: 'hi' }),
  ],
  sheet: [],
  create: [],
  search: [],
};

export const DEFAULT_BLOCKS = {
  home: [{ id: 'b1', t: 'text', head: 'Welcome to LyrianVTT', body: 'This is a test site with sample data. Staff can edit or remove this notice in the Web editor.', layer: false }],
};

export const emptyLayout = () => ({ order: [], span: {}, rows: {}, hide: [], start: {}, off: {} });
export const emptyDoc = () => ({ blocks: [], tiles: [], layout: { desktop: emptyLayout(), tablet: emptyLayout(), phone: emptyLayout() }, sections: [], removed: [] });

export const DEFAULT_FOOTER = {
  org: "Angel's Sword",
  tag: 'The Lyrian Chronicles',
  about: "LyrianVTT is a virtual tabletop for the Angel's Sword tabletop RPG. This sample footer is edited by staff.",
  cols: [
    { h: 'Explore', items: 'Rulebook | #rulebook\nCompendium | #compendium\n@k-help' },
    { h: 'Official', items: `Official rulebook | ${RULES_URL}\nMonster entries | ${MON_URL}\n@k-patreon` },
    { h: 'Community', items: 'Games | #games\nFriends | #friends\nHomebrew | #homebrew' },
  ],
  contactH: 'Contact',
  contact: 'Help and support | #help\nAngel Sword site | https://rpg.angelssword.com',
  legal: 'Privacy | #help\nTerms | #help\nCookies | #help',
  copy: "(c) Angel's Sword. Company details to be confirmed by the site owner.",
  note: 'LyrianVTT is a fan-built prototype. The rulebook wording lives on the official page.',
};

export const DEFAULT_LINKS = [
  { id: 'k-rules', label: 'Official rulebook', type: 'web', url: RULES_URL, icon: 'i-book', style: 'gold', newTab: 1 },
  { id: 'k-patreon', label: 'Support on Patreon', type: 'web', url: PATREON_URL, icon: 'i-star', style: '', newTab: 1 },
  { id: 'k-help', label: 'Help and support', type: 'page', url: 'help', icon: 'i-help', style: '', newTab: 0 },
  { id: 'k-games', label: 'Find a table', type: 'page', url: 'games', icon: 'i-dice', style: 'gold', newTab: 0 },
];
export const DEFAULT_ICONS = [
  { id: 'i-book', name: 'Book', spec: { shape: 'shield', color: 'gold', sym: 'book' } },
  { id: 'i-dice', name: 'Dice', spec: { shape: 'circle', color: 'ice', sym: 'dice' } },
  { id: 'i-star', name: 'Star', spec: { shape: 'diamond', color: 'violet', sym: 'star' } },
  { id: 'i-help', name: 'Key', spec: { shape: 'hex', color: 'teal', sym: 'key' } },
];
export const ICON_SHAPES = ['circle', 'shield', 'diamond', 'hex', 'square'];
export const ICON_COLORS = ['gold', 'teal', 'ember', 'violet', 'ice', 'ink'];
export const ICON_SYMBOLS = ['star', 'sword', 'book', 'scroll', 'dice', 'flame', 'tower', 'key', 'heart'];

// Interlude actions: names and IP costs only (null = no cost stated on the official list). No rule wording.
export const INTERLUDE_ACTIONS = [
  ['Appraise Item', 1], ['Crafting', 1], ['Heal Injury', 1], ['Job', 1], ['Open Shop', 1], ['Recover', 1], ['Mentor Class', 1], ['Learn Class', 1],
  ['Gather', null], ['Investigate', null], ['Research', null], ['Rest', null], ['Train', null], ['Errands', 0],
].map(([name, cost]) => ({ name, cost }));

export const SAFETY_TOPICS = ['Graphic violence', 'Horror and dread', 'Romance', 'Death of a character', 'Real-world prejudice', 'Spiders and insects'];

// Sample character-creation options (the prototype's placeholders until rules data is loaded).
export const CREATE_OPTIONS = {
  sample: true,
  steps: ['Race', 'Stats', 'Breakthroughs', 'Classes', 'Skills', 'Equipment', 'Review'],
  races: ['Fae · Selkie', 'Sample race 2', 'Sample race 3'],
  classes: ['Hydromancer', 'Cryomancer', 'Medic'],
  breakthroughs: [['Light Armor Training', 25], ["Divine's Chosen", 0], ['Fae Flash Acrobat', 50], ['Light Sleeper', 75], ['Elemental Affinity', 150]].map(([name, cost]) => ({ name, cost })),
  skills: ['Athletics', 'History', 'Linguistics', 'Magic', 'Medicine', 'Survival', 'Negotiation'],
  equipment: [['Medical Kit', 500], ['Alchemy Rig', 50], ['Shock Stick', 1500], ['Armor (Light)', 500], ["Adventurer's Kit", 100], ['Healing Potion', 150]].map(([name, cost]) => ({ name, cost })),
};
