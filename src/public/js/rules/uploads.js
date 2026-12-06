// rules/uploads.js (v0.5.11): how large an uploaded picture may be, in one place for the browser and the server. The owner's rule:
// every picture upload has room for a 4K picture (3840 by 2160). A picture is never made larger than it was drawn.
const MB = 1024 * 1024;
/** The widest a picture is stored, in pixels. A 4K picture is 3840 wide. */
export const OUT_W = 3840;
/** The largest file the browser will open to frame (the stored result is smaller). */
export const PICK_MAX = 48 * MB;
/** The largest stored file for each purpose, in bytes. `map` is a still picture; an animated one has its own, older limit. */
export const UPLOAD_MAX = Object.freeze({ slot: 16 * MB, section: 16 * MB, block: 16 * MB, banner: 12 * MB, map: 24 * MB, worldmap: 24 * MB, token: 8 * MB, portrait: 8 * MB, handout: 16 * MB, icon: 512 * 1024 });
/** The largest request the server reads for an upload: the largest picture, and a little for the envelope. */
export const UPLOAD_BODY_MAX = 24 * MB + 64 * 1024;
export const mb = (bytes) => Math.round(bytes / MB);
