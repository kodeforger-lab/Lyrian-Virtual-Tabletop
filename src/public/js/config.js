// config.js: constants shared by the whole front end. No secrets live here or anywhere in browser storage.
export const RULES_URL = 'https://rpg.angelssword.com/game/latest/rulebook';
export const MON_URL = 'https://rpg.angelssword.com/game/latest/monsters/';
export const OFFICIAL_URL = 'https://rpg.angelssword.com';
export const PATREON_URL = 'https://www.patreon.com/c/angelsswordrpg/membership';
export const APP_NAME = 'LyrianVTT';
// Pages visible to guests. Everything else sends a guest to the sign-in prompt.
export const OPEN_PAGES = ['notfound', 'home', 'games', 'rulebook', 'compendium', 'help', 'search', 'signin', 'invite', 'create', 'faq', 'worldmap', 'custom'];
// Pages whose tiles staff can arrange in the overlay editor.
export const LAYOUT_PAGES = ['home', 'games', 'room', 'setup', 'characters', 'sheet', 'create', 'rulebook', 'compendium', 'friends', 'account', 'staff', 'homebrew', 'help', 'faq', 'worldmap'];
// Pages in the web editor's page picker (those with blocks/tiles).
export const EDITOR_PAGES = [['home', 'Home'], ['games', 'Games'], ['room', 'Game room'], ['setup', 'Table setup'], ['characters', 'Characters'], ['rulebook', 'Rulebook'], ['compendium', 'Compendium'], ['homebrew', 'Homebrew creator'], ['friends', 'Friends'], ['account', 'Account'], ['staff', 'Staff'], ['help', 'Help and support']];
export const DEVICES = ['desktop', 'tablet', 'phone'];
export const device = () => (innerWidth >= 1000 ? 'desktop' : innerWidth >= 680 ? 'tablet' : 'phone');
export const LS = {
  get(k) { try { return localStorage.getItem('lyrianvtt_' + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('lyrianvtt_' + k, v); } catch { /* storage may be blocked */ } },
  del(k) { try { localStorage.removeItem('lyrianvtt_' + k); } catch { /* ignore */ } },
};
