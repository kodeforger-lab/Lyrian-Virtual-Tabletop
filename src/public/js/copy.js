// copy.js: strings from docs/ux/copy.md that code needs (error headlines by API code, notices). Owner of the wording: Wayfinder.
const BY_CODE = {
  unauthenticated: 'Sign in to do that. You can keep browsing as a guest.',
  not_staff: 'This area is for staff.',
  needs_admin: 'That needs the Admin level. You are signed in as a Moderator. Ask an Admin.',
  not_gm: 'Only the GM of this game can do that.',
  not_member: 'You are not at this table. Open the game room to join or ask to spectate.',
  bad_origin: 'That request did not come from this page. Reload the page and try again.',
  bad_csrf: 'That request did not come from this page. Reload the page and try again.',
  restricted: 'Your account is restricted from public games. Private and friends-only games still work.',
  blocked: 'You cannot do that with this account.',
  not_found: 'We could not find that. It may have been removed, or you may not have access.',
  validation_failed: 'Check the highlighted fields.',
  stale_draft: 'Someone changed this while you were editing. Reload to see their version. Your text is kept below so you can copy it.',
  game_full: 'That table is full. Ask to spectate or look for another table.',
  already_member: 'You are already at this table. Open the game room.',
  locked_in_session: 'That cannot change while a session is running. Stop the session first.',
  last_admin: 'There must be at least one Admin. Make someone else an Admin first.',
  name_taken: 'That name is taken. Try another.',
  already_taken: 'Someone else already took that item.',
  session_not_live: 'The session is not running yet. Enter game turns on when the GM starts it.',
  not_pending: 'That request was already handled.',
  payload_too_large: 'That file is too large. Pick a smaller file.',
  unsupported_media_type: 'That file type is not supported. Use a PNG, JPG or WebP image.',
  rate_limited: 'You are doing that too quickly. Wait a moment and try again.',
  not_available: 'This is not connected yet. Patreon linking and the official-site link open when the owner supplies access.',
  internal: 'Something went wrong on our side. Try again. If it keeps happening, report a problem.',
  offline: 'Could not reach the server. Check your connection and try again.',
};
/** Friendly sentence for an API error code. Falls back to the server's own message. */
export function errCopy(code, serverMessage) {
  if (code === 'validation_failed' && serverMessage) return serverMessage;
  return BY_CODE[code] || serverMessage || 'Something went wrong. Try again.';
}
export const COOKIE_TEXT = 'LyrianVTT uses one cookie to keep you signed in on this browser. Your display settings, such as theme and text size, are saved on this device. There are no advertising or tracking cookies.';
export const EMPTY = {
  yourGames: 'You are not at any table yet.',
  invitations: 'No invitations right now.',
  notices: 'No new notices.',
  noOpen: 'No open public tables right now. You can create your own or look for a group.',
  noChars: 'You have no characters yet. Import one from the official builder or create one here.',
  noGame: 'No game open. Pick a game from Home or Games.',
  notGm: 'Table setup is for the GM of this game.',
  board: 'No posts yet.',
  journal: 'Nothing written yet. Your GM can read player journals.',
  friends: 'You have no friends on the list yet. Search for a player by name.',
  handouts: 'The GM has not shared any handouts.',
  schedule: 'No sessions are scheduled.',
};
