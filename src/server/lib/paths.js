// Where the copies of the database are kept: a "backups" folder beside the database, unless LYRIANVTT_BACKUP_DIR names another one
// (for example a folder on another drive, or one a sync program uploads). No imports that need the built-in SQLite.
import path from 'node:path';
export const backupDirFor = (dbFile) => (process.env.LYRIANVTT_BACKUP_DIR ? path.resolve(process.env.LYRIANVTT_BACKUP_DIR) : path.join(path.dirname(path.resolve(dbFile)), 'backups'));
