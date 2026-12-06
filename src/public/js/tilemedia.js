// tilemedia.js (v0.3.11): which video and embed addresses the Video and Approved embed tiles may play. Same rules as server/tilecheck.js.
export function videoOf(url) {
  const u = String(url || '').trim();
  let m = u.match(/^https:\/\/(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)([A-Za-z0-9_-]{11})(?:[&?#].*)?$/);
  if (m) return { kind: 'youtube', id: m[1], src: `https://www.youtube-nocookie.com/embed/${m[1]}?autoplay=1&rel=0` };
  m = u.match(/^https:\/\/youtu\.be\/([A-Za-z0-9_-]{11})(?:[?#].*)?$/);
  if (m) return { kind: 'youtube', id: m[1], src: `https://www.youtube-nocookie.com/embed/${m[1]}?autoplay=1&rel=0` };
  m = u.match(/^https:\/\/(?:www\.|player\.)?vimeo\.com\/(?:video\/)?(\d{5,12})(?:[/?#].*)?$/);
  if (m) return { kind: 'vimeo', id: m[1], src: `https://player.vimeo.com/video/${m[1]}?autoplay=1&dnt=1` };
  return null;
}
export function embedOf(url) {
  const u = String(url || '').trim();
  let m = u.match(/^https:\/\/(?:www\.)?twitch\.tv\/([A-Za-z0-9_]{3,25})\/?$/);
  if (m) return { kind: 'twitch', id: m[1].toLowerCase(), src: `https://player.twitch.tv/?channel=${m[1].toLowerCase()}&parent=${location.hostname}&muted=true` };
  m = u.match(/^https:\/\/(?:www\.)?discord(?:app)?\.com\/widget\?id=(\d{15,22})(?:&.*)?$/);
  if (m) return { kind: 'discord', id: m[1], src: `https://discord.com/widget?id=${m[1]}&theme=dark` };
  return null;
}
