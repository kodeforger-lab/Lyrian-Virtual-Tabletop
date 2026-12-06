// server/tilecheck.js (v0.3.11): checks for the web editor's tile settings that the schema alone cannot express.
// The browser has the same rules in public/js/tilemedia.js; keep the two in step.
import { E } from './lib/http.js';

const ASSET_RE = /^ast_[0-9a-f]{6,40}$/;
const cols = (line) => String(line).split('|').map((x) => x.trim());
const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);

/** Picture ids written into a tile's lines (gallery: first column; card slider: fourth column). */
export function tileLineAssets(t) {
  const at = { gallery: 0, slider: 3 }[t.type];
  if (at === undefined) return [];
  return lines(t.cfg && t.cfg.items).map((l) => cols(l)[at]).filter((x) => x && ASSET_RE.test(x));
}

/** A YouTube or Vimeo address as { kind, id }, or null. Only these two hosts may be played in a Video tile. */
export function videoOf(url) {
  const u = String(url || '').trim();
  let m = u.match(/^https:\/\/(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)([A-Za-z0-9_-]{11})(?:[&?#].*)?$/);
  if (m) return { kind: 'youtube', id: m[1] };
  m = u.match(/^https:\/\/youtu\.be\/([A-Za-z0-9_-]{11})(?:[?#].*)?$/);
  if (m) return { kind: 'youtube', id: m[1] };
  m = u.match(/^https:\/\/(?:www\.|player\.)?vimeo\.com\/(?:video\/)?(\d{5,12})(?:[/?#].*)?$/);
  if (m) return { kind: 'vimeo', id: m[1] };
  return null;
}

/** A Twitch channel or a Discord server widget as { kind, id }, or null. Only these may be shown in an Approved embed tile. */
export function embedOf(url) {
  const u = String(url || '').trim();
  let m = u.match(/^https:\/\/(?:www\.)?twitch\.tv\/([A-Za-z0-9_]{3,25})\/?$/);
  if (m) return { kind: 'twitch', id: m[1].toLowerCase() };
  m = u.match(/^https:\/\/(?:www\.)?discord(?:app)?\.com\/widget\?id=(\d{15,22})(?:&.*)?$/);
  if (m) return { kind: 'discord', id: m[1] };
  return null;
}

const DATE_TILES = new Set(['countdown', 'poll', 'announce', 'status']);
const PICKS = {
  callout: ['info', 'tip', 'warn'], divider: ['diamond', 'line', 'knot'], status: ['maint', 'outage', 'info'],
};

/** Throws a 400 naming the tile when its settings break a rule. assetPurpose(id) -> purpose string or null. */
export function checkTileCfg(t, assetPurpose = () => null) {
  const c = t.cfg || {}; const field = (k) => `tiles.${t.id}.cfg.${k}`;
  const bad = (k, msg) => { throw E.badRequest(msg, [{ field: field(k), message: msg }]); };
  if (c.url) {
    if (t.type === 'video') { if (!videoOf(c.url)) bad('url', 'Use a YouTube or Vimeo address.'); }
    else if (t.type === 'embed') { if (!embedOf(c.url)) bad('url', 'Use a Twitch channel address or a Discord server widget address.'); }
    else if (!/^https:\/\/[^\s]+$/.test(c.url)) bad('url', 'Use an https:// address.');
  }
  if (c.date) {
    if (!DATE_TILES.has(t.type)) bad('date', 'This tile does not take a date.');
    if (!Number.isFinite(Date.parse(c.date))) bad('date', 'That is not a date and time.');
  }
  if (c.pick && PICKS[t.type] && !PICKS[t.type].includes(c.pick)) bad('pick', `Choose one of: ${PICKS[t.type].join(', ')}.`);
  if (c.asset) {
    const p = assetPurpose(c.asset);
    if (t.type === 'audio' ? p !== 'audio' : p === 'audio') bad('asset', t.type === 'audio' ? 'The Audio player needs a sound file.' : 'This tile needs a picture, not a sound file.');
  }
  if (t.type === 'poll') {
    const n = lines(c.items).length;
    if (n && (n < 2 || n > 8)) bad('items', 'A poll needs 2 to 8 options, one per line.');
  }
  if (t.type === 'table' && lines(c.items).some((l) => cols(l).length > 8)) bad('items', 'A table can have up to 8 columns.');
}
