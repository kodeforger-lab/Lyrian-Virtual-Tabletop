// staff/drafthistory.js (v0.5.6, split out of the web editor): the two engines the editor's draft runs on, with nothing of the
// editor's screen in them. `draftHistory` is undo and redo over one JSON document; `autosaver` saves a little while after the last
// change, never two saves at once. The editor owns the document and says how to read, replace and save it.

/** Undo and redo. get() returns the document as it is now; set(doc) replaces it. Snapshots are JSON, so the document must be plain data. */
export function draftHistory({ get, set, limit = 80 }) {
  let undo = [], redo = [];
  const snap = () => JSON.stringify(get());
  return {
    /** Remember the document as it is, then make the change. A new change forgets what could have been redone. */
    commit(change) { undo.push(snap()); if (undo.length > limit) undo.shift(); redo = []; change(); },
    /** Remember the document without changing it (the caller is about to replace it wholesale). */
    mark() { undo.push(snap()); if (undo.length > limit) undo.shift(); },
    undo() { if (!undo.length) return false; redo.push(snap()); set(JSON.parse(undo.pop())); return true; },
    redo() { if (!redo.length) return false; undo.push(snap()); set(JSON.parse(redo.pop())); return true; },
    reset() { undo = []; redo = []; },
    canUndo: () => undo.length > 0, canRedo: () => redo.length > 0,
  };
}

/** Debounced, one-at-a-time saving. save() is async; a change made while a save is running is saved right after it. */
export function autosaver({ save, delay = 600, retry = 400, timers = { set: (f, ms) => setTimeout(f, ms), clear: (t) => clearTimeout(t) } }) {
  let timer = 0, running = false;
  const run = async () => { if (running) { timer = timers.set(run, retry); return; } running = true; try { await save(); } finally { running = false; } };
  return {
    /** Something changed: save after the quiet delay. */
    touch() { timers.clear(timer); timer = timers.set(run, delay); },
    /** Save now if `dirty`, and wait for it (before leaving the page, or before publishing). */
    async flush(dirty) { if (!dirty) return; timers.clear(timer); await run(); },
    cancel() { timers.clear(timer); },
    /** Save now, through the same one-at-a-time door (if a save is running, this one follows it). */
    now() { timers.clear(timer); return run(); },
    saving: () => running,
  };
}
