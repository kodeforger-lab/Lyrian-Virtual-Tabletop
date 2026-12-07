// Characters: list/create/import (.aschar)/read/update/delete/export, plus dev sample.
import { v } from '../lib/validate.js';
import { E, ApiError } from '../lib/http.js';
import { parseJson } from '../lib/util.js';
import { INTERLUDE_ACTIONS } from '../defaults.js';
import { builderDataset, summarize, toDetails, checkedBuild, draftRevision } from './builder.js';
import { toSheet } from '../../public/js/rules/build.js';
import { defaultSheet, charOut, charData, sheetFields, sheetPartial, importSchema, mapAschar, newCharId } from '../characters.js';
import { ensureLedger, ledgerSpendIp, reportOver } from '../leveling.js';

const MAX_CHARS = 100;
const createSchema = v.obj(Object.fromEntries(Object.entries(sheetFields).map(([k, s]) => [k, k === 'name' ? s : v.opt(s)])));

export function register(app) {
  const r = app.router;
  const db = app.db;

  const savesFor = (row) => {
    const rows = db.all("SELECT m.save_mode, m.game_id, g.name, u.display_name AS gm FROM game_members m JOIN games g ON g.id = m.game_id JOIN users u ON u.id = g.gm_id WHERE m.character_id = ? AND m.role = 'player'", row.id);
    const master = rows.some((x) => x.save_mode === 'master');
    const saves = [{ name: 'Master sheet', where: master ? 'All synced campaigns' : 'Not in a campaign yet' }];
    for (const x of rows) saves.push({ name: x.name, gameId: x.game_id, where: x.save_mode === 'shared' ? `Shared save, GM ${x.gm}` : x.save_mode === 'master' ? 'Synced to the master sheet' : 'Separate save' });
    return saves;
  };
  const out = (row) => charOut(row, savesFor(row), app.worldLoc);
  const owned = (id, user) => {
    const c = db.get('SELECT * FROM characters WHERE id = ?', id);
    if (!c || c.owner_id !== user.id) throw E.notFound('No such character.');
    return c;
  };
  const locked = (id) => !!db.get("SELECT 1 AS x FROM game_members m JOIN games g ON g.id = m.game_id WHERE m.character_id = ? AND g.session != 'off'", id);
  const insert = (ownerId, sheet, vault) => {
    const id = newCharId(); const now = app.clock.now();
    ensureLedger(sheet); // what has been paid for starts as what the new character holds
    db.run('INSERT INTO characters (id, owner_id, vault, name, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', id, ownerId, vault, sheet.name, charData(sheet), now, now);
    return id;
  };
  const checkLimit = (user) => { if (db.get('SELECT COUNT(*) AS n FROM characters WHERE owner_id = ?', user.id).n >= MAX_CHARS) throw E.conflict(`You can keep up to ${MAX_CHARS} characters.`, 'limit_reached'); };

  r.get('/api/characters', { auth: 'user' }, (ctx) => ({ characters: db.all('SELECT * FROM characters WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC', ctx.user.id).map(out) }));

  r.post('/api/characters', { auth: 'user', schema: createSchema }, (ctx) => {
    checkLimit(ctx.user);
    const b = ctx.body;
    const main = b.main || {};
    const derived = b.derived || { HP: 20 + (main.Toughness ?? 2) * 5, Mana: (main.Focus ?? 2) * 2 };
    const sheet = defaultSheet({ ...b, derived, src: 'Created in LyrianVTT' });
    sheet.name = b.name;
    const id = insert(ctx.user.id, sheet, null);
    return { character: out(db.get('SELECT * FROM characters WHERE id = ?', id)) };
  });

  // Create from the character builder. The browser sends its build choices only; stats, budgets and the sheet are computed here with the shared rules module.
  r.post('/api/characters/build', { auth: 'user', limit: 80 * 1024, schema: v.obj({ build: v.json({ maxBytes: 60000 }), vaultId: v.opt(v.str({ max: 80 })), keepDraft: v.opt(v.bool()), draftRevision: v.opt(v.str({ max: 64 })) }) }, (ctx) => db.tx(() => {
    checkLimit(ctx.user);
    const { b, errs } = checkedBuild(ctx.body.build, true);
    if (errs.length) throw new ApiError(400, 'validation_failed', 'This build breaks a character builder rule: ' + errs[0].msg, toDetails(errs));
    const D = builderDataset();
    const sheet = defaultSheet({ ...toSheet(b, D), build: b });
    const vault = ctx.body.vaultId || null;
    if (vault && db.get('SELECT 1 AS x FROM characters WHERE owner_id = ? AND vault = ?', ctx.user.id, vault)) throw E.conflict('A character with that vault id already exists.', 'duplicate');
    const id = insert(ctx.user.id, sheet, vault);
    if (!ctx.body.keepDraft) {
      const current = db.get('SELECT data, updated_at FROM builder_drafts WHERE owner_id = ?', ctx.user.id);
      if (!ctx.body.draftRevision || draftRevision(current) === ctx.body.draftRevision) {
        db.run('DELETE FROM builder_drafts WHERE owner_id = ?', ctx.user.id);
      }
    }
    return { character: out(db.get('SELECT * FROM characters WHERE id = ?', id)), summary: summarize(b) };
  }));

  // The .aschar file is parsed in the browser and sent as JSON. Same vaultId updates in place instead of duplicating.
  r.post('/api/characters/import', { auth: 'user', limit: 1024 * 1024, schema: importSchema }, (ctx) => db.tx(() => {
    const { sheet, vault } = mapAschar(ctx.body.file);
    const again = vault ? db.get('SELECT * FROM characters WHERE owner_id = ? AND vault = ?', ctx.user.id, vault) : null;
    if (again) {
      if (locked(again.id)) throw E.conflict('That character is in a running session. Import again after the session.', 'locked_in_session');
      const old = parseJson(again.data, {});
      // Keep play-state the file does not carry (awards, IP, resources, custom abilities); refresh sheet content.
      const merged = defaultSheet({ ...old, ...sheet, resources: undefined, abilities: old.abilities, awards: old.awards, ip: old.ip, ipG: old.ipG, expG: old.expG, traits: old.traits, maxBurden: old.maxBurden, lv: old.lv, build: old.build });
      merged.resources = old.resources && sheet.derived ? { ...old.resources, hp: { cur: Math.min(old.resources.hp.cur, sheet.derived.HP || old.resources.hp.max), max: sheet.derived.HP || old.resources.hp.max }, mana: { cur: Math.min(old.resources.mana.cur, sheet.derived.Mana), max: sheet.derived.Mana }, rp: { cur: Math.min(old.resources.rp.cur, sheet.derived.RP), max: sheet.derived.RP }, ap: { cur: Math.min(old.resources.ap.cur, sheet.derived.AP), max: sheet.derived.AP } } : merged.resources;
      merged.name = sheet.name;
      db.run('UPDATE characters SET name = ?, data = ?, updated_at = ? WHERE id = ?', sheet.name, charData(merged), app.clock.now(), again.id);
      reportOver(app, again.id);
      return { character: out(db.get('SELECT * FROM characters WHERE id = ?', again.id)), created: false };
    }
    checkLimit(ctx.user);
    const id = insert(ctx.user.id, defaultSheet(sheet), vault);
    // defaultSheet strips name; re-add via column (already inserted with sheet.name through insert()).
    return { character: out(db.get('SELECT * FROM characters WHERE id = ?', id)), created: true };
  }));

  r.get('/api/characters/:id', { auth: 'user' }, (ctx) => {
    const c = db.get('SELECT * FROM characters WHERE id = ?', ctx.params.id);
    if (!c) throw E.notFound('No such character.');
    if (c.owner_id !== ctx.user.id) {
      // A GM may read the sheet of a character that is active in their game.
      const gm = db.get('SELECT 1 AS x FROM game_members m JOIN games g ON g.id = m.game_id WHERE m.character_id = ? AND g.gm_id = ?', c.id, ctx.user.id);
      if (!gm) throw E.notFound('No such character.');
    }
    return { character: out(c) };
  });

  r.patch('/api/characters/:id', { auth: 'user', schema: sheetPartial }, (ctx) => db.tx(() => {
    const c = owned(ctx.params.id, ctx.user);
    if (c.life_status === 'dead') throw E.conflict('That character has fallen and can no longer be changed.', 'character_dead');
    if (locked(c.id)) throw E.conflict('This character is in a running session. Use the table controls.', 'locked_in_session');
    const cur = parseJson(c.data, {});
    const b = ctx.body;
    const next = { ...cur, ...b };
    if (b.resources) {
      next.resources = { ...cur.resources };
      for (const [k, val] of Object.entries(b.resources)) { next.resources[k] = { max: val.max, cur: Math.min(val.cur, val.max) }; }
    }
    const name = b.name || c.name;
    db.run('UPDATE characters SET name = ?, data = ?, updated_at = ? WHERE id = ?', name, charData({ ...next, name }), app.clock.now(), c.id);
    reportOver(app, c.id);
    return { character: out(db.get('SELECT * FROM characters WHERE id = ?', c.id)) };
  }));

  r.del('/api/characters/:id', { auth: 'user' }, (ctx) => db.tx(() => {
    const c = owned(ctx.params.id, ctx.user);
    if (locked(c.id)) throw E.conflict('This character is in a running session.', 'locked_in_session');
    db.run("UPDATE game_members SET character_id = NULL, save_mode = 'new', save_pending = 0, ready = 0 WHERE character_id = ?", c.id);
    db.run('DELETE FROM table_tokens WHERE character_id = ?', c.id);
    db.run('DELETE FROM characters WHERE id = ?', c.id);
    return { ok: true };
  }));

  // Export uses the same shape the importer reads, so export then import round-trips.
  r.get('/api/characters/:id/export', { auth: 'user' }, (ctx) => {
    const row = owned(ctx.params.id, ctx.user);
    const c = out(row);
    const [primaryRaceName, ancestryName] = String(c.line || '').split(' · ');
    const lower = (o) => Object.fromEntries(Object.entries(o).map(([k, val]) => [k[0].toLowerCase() + k.slice(1), val]));
    return {
      format: 'angelssword-character', version: 1,
      character: {
        name: c.name, vaultId: c.vault || undefined,
        race: { primaryRaceName: primaryRaceName || undefined, ancestryName: ancestryName || undefined },
        effectiveMainStats: lower(c.main), effectiveSubStats: lower(c.sub),
        derivedStats: { hp: c.derived.HP, mana: c.derived.Mana, rp: c.derived.RP, ap: c.derived.AP, evasion: c.derived.Evasion, guard: c.derived.Guard, savebonus: c.derived.Save, initiative: c.derived.Initiative, potency: c.derived.Potency, speed: c.derived.Speed },
        classes: c.classes.map(([name, levels]) => ({ name, levels })),
        breakthroughs: c.bt.map((name) => ({ name })),
        skills: Object.fromEntries(Object.entries(c.skills).map(([k, points]) => [k, { points }])),
        inventory: c.inv.map((i) => ({ name: i.name, qty: i.qty })),
        resources: { classExp: c.exp },
      },
    };
  });


  // ---------- interlude IP ----------
  // Leveling lives in the game lobby (routes/leveling.js): it spends only what the GM granted. Interlude actions spend saved IP here.
  r.post('/api/characters/:id/spend-ip', { auth: 'user', schema: v.obj({ action: v.str({ min: 1, max: 40 }) }) }, (ctx) => db.tx(() => {
    const row = owned(ctx.params.id, ctx.user);
    if (row.life_status === 'dead') throw E.conflict('That character has fallen and can no longer be changed.', 'character_dead');
    if (locked(row.id)) throw E.conflict('That character is in a running session. Spend IP between sessions.', 'locked_in_session');
    const act = INTERLUDE_ACTIONS.find((a) => a.name === ctx.body.action);
    if (!act) throw E.badRequest('That is not an interlude action.', [{ field: 'action', message: 'must be one of GET /api/reference/interlude-actions' }]);
    if (act.cost === null) throw E.conflict('The official list states no IP cost for that action. Agree it with your GM.', 'conflict');
    const sheet = parseJson(row.data, {});
    if ((sheet.ip || 0) < act.cost) throw E.conflict(`That costs ${act.cost} IP and you have ${sheet.ip || 0}.`, 'insufficient');
    ledgerSpendIp(sheet, act.cost); sheet.ip = (sheet.ip || 0) - act.cost;
    db.run('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?', charData({ name: row.name, ...sheet }), app.clock.now(), row.id);
    return { character: out(db.get('SELECT * FROM characters WHERE id = ?', row.id)) };
  }));

  // DEV ONLY: the prototype's sample character (Misen Tenga), so a fresh account has something to play with.
  r.post('/api/dev/sample-character', { auth: 'user' }, (ctx) => {
    if (!app.config.devAuth) throw E.notFound('No such endpoint.');
    checkLimit(ctx.user);
    const sheet = defaultSheet({
      line: 'Fae · Selkie', main: { Power: 5, Focus: 3, Agility: 6, Toughness: 4 }, sub: { Fitness: 5, Cunning: 3, Reason: 4, Awareness: 4, Presence: 1 },
      derived: { HP: 60, Mana: 11, RP: 8, AP: 4, Evasion: 13, Guard: 4, Save: 4, Initiative: 6, Potency: 14, Speed: 20 },
      classes: [['Hydromancer', 8], ['Cryomancer', 3], ['Medic', 3]],
      bt: ['Light Armor Training', "Divine's Chosen: Makai", 'Fae Flash Acrobat (Fae)', 'Light Sleeper', 'Elemental Affinity: Ice'],
      skills: { Athletics: 3, History: 2, Linguistics: 2, Magic: 10, Medicine: 15, Survival: 2, Negotiation: 1 },
      inv: [{ name: 'Medical Kit', qty: 1, burden: 2 }, { name: 'Alchemy Rig', qty: 1, burden: 1 }, { name: 'Shock Stick', qty: 1, burden: 1, note: 'main hand' }, { name: 'Armor (Light)', qty: 1, burden: 1 }, { name: "Adventurer's Kit", qty: 1, burden: 1 }, { name: 'Torch', qty: 2, burden: 0 }, { name: 'Healing Potion', qty: 2, burden: 1 }],
      exp: 1000, expG: 1400, ip: 2, ipG: 5, maxBurden: 10,
      traits: ['Faerie Flash', 'Aquatic Fae', 'Seal Cloak', 'Blue Soul', 'Light Armor Training', "Divine's Chosen: Makai", 'Fae Flash Acrobat (Fae)', 'Light Sleeper', 'Elemental Affinity: Ice', 'Languages: Sylvan, Common'],
      resources: { hp: { cur: 28, max: 60 }, mana: { cur: 2, max: 11 }, rp: { cur: 6, max: 8 }, ap: { cur: 4, max: 4 }, shield: { cur: 0, max: 20 } },
      awards: [{ exp: 200, ip: 1, note: 'Session 3: the archive vault', by: 'Rook', at: 'Session 3' }],
      src: 'Sample character (dev)',
    });
    sheet.name = 'MIsEN TENGA';
    const id = insert(ctx.user.id, sheet, 'sample_misen_' + ctx.user.id.slice(-6));
    return { character: out(db.get('SELECT * FROM characters WHERE id = ?', id)) };
  });
}
