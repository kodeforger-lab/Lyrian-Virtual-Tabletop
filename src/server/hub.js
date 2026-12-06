// Server-sent-events hub. One set of subscribers per game table. Privacy is applied per subscriber at fan-out time.
// A connection that stops reading (a laptop that went to sleep, a stalled network) would otherwise let the server's memory
// grow with every event for as long as the socket stays open. Past this much unsent data the connection is cut; the browser
// reconnects by itself and the table sends it a "resync", so nothing is lost.
export const MAX_BUFFERED_BYTES = 1024 * 1024;
export class Hub {
  constructor() { this.games = new Map(); this.timer = null; }

  subscribe(gameId, sub, res) {
    let set = this.games.get(gameId);
    if (!set) { set = new Set(); this.games.set(gameId, set); }
    const entry = { ...sub, res, id: 0 };
    set.add(entry);
    res.on('close', () => { set.delete(entry); if (!set.size && this.games.get(gameId) === set) this.games.delete(gameId); });
    res.on('error', () => { /* a write to a connection that just closed: the 'close' handler above does the clean-up */ });
    if (!this.timer) {
      this.timer = setInterval(() => this.heartbeat(), 20000);
      this.timer.unref();
    }
    return entry;
  }
  write(entry, event, data) {
    entry.id += 1;
    try { entry.res.write(`id: ${entry.id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* connection gone */ }
    this.cutIfStalled(entry);
  }
  cutIfStalled(entry) {
    if ((entry.res.writableLength || 0) > MAX_BUFFERED_BYTES) { try { entry.res.destroy(); } catch { /* gone */ } return true; }
    return false;
  }
  // audience(sub) -> payload | null. Null means this subscriber must not see the event.
  publish(gameId, event, audience) {
    const set = this.games.get(gameId);
    if (!set) return;
    for (const sub of set) {
      const payload = typeof audience === 'function' ? audience(sub) : audience;
      if (payload !== null && payload !== undefined) this.write(sub, event, payload);
    }
  }
  // Drop subscribers of a game (e.g. when a member is removed) so they must re-authenticate on reconnect.
  kick(gameId, userId) {
    const set = this.games.get(gameId);
    if (!set) return;
    for (const sub of [...set]) if (sub.userId === userId) { try { sub.res.end(); } catch { /* ignore */ } set.delete(sub); }
  }
  heartbeat() {
    for (const set of this.games.values()) for (const sub of [...set]) { try { sub.res.write(': ping\n\n'); } catch { /* ignore */ } this.cutIfStalled(sub); }
  }
  close() {
    if (this.timer) clearInterval(this.timer);
    for (const set of this.games.values()) for (const sub of set) { try { sub.res.end(); } catch { /* ignore */ } }
    this.games.clear();
  }
}
