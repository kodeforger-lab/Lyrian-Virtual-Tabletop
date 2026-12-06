// Two things that quietly damage a database that lives in a folder: a sync program copying it while it is being written, and a full disk.
// Pure functions (no disk access), so they can be tested with made-up paths and sizes.

// Folders that a sync service keeps in step with the cloud. SQLite writes to its file and to a side file at the same time; a sync program
// that uploads or restores one of them mid-write can leave the pair out of step, which looks like a damaged database.
const SYNC_NAMES = [
  [/^onedrive(\b|$)/i, 'OneDrive'], [/^dropbox\b/i, 'Dropbox'], [/^google ?drive\b/i, 'Google Drive'], [/^my drive$/i, 'Google Drive'],
  [/^icloud ?drive\b/i, 'iCloud Drive'], [/^com~apple~clouddocs$/i, 'iCloud Drive'], [/^mobile documents$/i, 'iCloud Drive'],
  [/^box( sync)?$/i, 'Box'], [/^cloudstorage$/i, 'a cloud storage folder'], [/^pcloud/i, 'pCloud'], [/^mega(sync)?$/i, 'MEGA'], [/^nextcloud\b/i, 'Nextcloud'], [/^owncloud\b/i, 'ownCloud'], [/^sync\.com$/i, 'Sync.com'],
];
export function syncedFolder(dir) {
  for (const seg of String(dir).split(/[\\/]+/)) {
    for (const [re, name] of SYNC_NAMES) if (re.test(seg)) return name;
  }
  return null;
}
export const syncedFolderMessage = (name, dir) => `The data folder ${dir} looks like it is inside ${name}. A sync program can copy a database while it is being written and leave it damaged. Keep the data folder somewhere that is not synced (for example DATA_DIR=C:\\LyrianVTT-data or DATA_DIR=$HOME/lyrianvtt-data), or pause syncing while the app runs. The daily backups are what to sync, not the live file.`;

const MB = 1024 * 1024;
// bytes free -> null (plenty), 'low' (under 1 GB), 'critical' (under 50 MB)
export function spaceLevel(freeBytes) {
  if (!Number.isFinite(freeBytes)) return null;
  if (freeBytes < 50 * MB) return 'critical';
  if (freeBytes < 1024 * MB) return 'low';
  return null;
}
export const freeText = (b) => (b >= 1024 * MB ? `${(b / (1024 * MB)).toFixed(1)} GB` : `${Math.round(b / MB)} MB`);
