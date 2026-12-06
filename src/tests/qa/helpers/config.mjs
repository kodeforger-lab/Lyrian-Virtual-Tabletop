// Test-mode knobs. Names confirmed from server/app.js (2026-11-22): LYRIANVTT_DB (full db file path), LYRIANVTT_DEV_AUTH ('0' turns dev sign-in off, default ON),
// LYRIANVTT_HOST, PORT. DATA_DIR is NOT read by the server (see BUG-011); the harness sets both so it works either way.
export const DEV_ENV = { LYRIANVTT_DEV_AUTH: '1', LYRIANVTT_RATE_LIMIT: 'off', LVTT_RATE_LIMIT: 'off' };
export const PROD_ENV = { LYRIANVTT_DEV_AUTH: '0' };
export const SKIP = 'server/index.js not built yet';
