import express from 'express';
import compression from 'compression';
import pg from 'pg';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const CODE_PREFIX = (process.env.CODE_PREFIX || 'ATSC').toUpperCase();
const OWNER_IDS = (process.env.OWNER_IDS || '3300480').split(',').map(s => s.trim()).filter(Boolean);
const SEED_LOCS = ['Mic cart', 'Theater office', 'Prop room', 'Lighting cage', 'Booth', 'Costume shop', 'Stage left wing'];
const CATS = ['Audio', 'Comms', 'Lighting', 'Props', 'Costumes', 'Effects', 'Tools', 'Supplies'];
const CONDS = ['good', 'repair', 'missing'];

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Add a Postgres database and reference its DATABASE_URL.');
  process.exit(1);
}
const isInternal = /railway\.internal|localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL);
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isInternal || process.env.PGSSL === 'off' ? false : { rejectUnauthorized: false },
  max: 8,
});

let SECRET = process.env.SESSION_SECRET || '';
const SETTINGS = { crewLock: false };

async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS items (
      code TEXT PRIMARY KEY, name TEXT NOT NULL, cat TEXT NOT NULL DEFAULT 'Supplies', home TEXT,
      status TEXT NOT NULL DEFAULT 'in', loc TEXT, holder TEXT, last_to TEXT, last_by TEXT, last_at BIGINT,
      cond TEXT NOT NULL DEFAULT 'good', notes TEXT NOT NULL DEFAULT '', created_at BIGINT);
    CREATE TABLE IF NOT EXISTS log (
      id SERIAL PRIMARY KEY, t BIGINT NOT NULL, code TEXT NOT NULL, type TEXT NOT NULL,
      to_name TEXT, from_name TEXT, loc TEXT, by_name TEXT, by_id TEXT, cond TEXT, note TEXT, prev JSONB);
    CREATE INDEX IF NOT EXISTS log_t_idx ON log (t DESC);
    CREATE INDEX IF NOT EXISTS log_code_idx ON log (code);
    ALTER TABLE log ADD COLUMN IF NOT EXISTS method TEXT;
    CREATE TABLE IF NOT EXISTS locations (name TEXT PRIMARY KEY, sort SERIAL);
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, seen BIGINT);
    CREATE TABLE IF NOT EXISTS admins (id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS roster (name TEXT PRIMARY KEY);
  `);
  const seeded = await pool.query(`SELECT v FROM settings WHERE k='seeded'`);
  if (!seeded.rowCount) {
    for (const l of SEED_LOCS) await pool.query(`INSERT INTO locations(name) VALUES($1) ON CONFLICT DO NOTHING`, [l]);
    await pool.query(`INSERT INTO settings(k,v) VALUES('seeded','1')`);
  }
  for (const id of OWNER_IDS) await pool.query(`INSERT INTO admins(id) VALUES($1) ON CONFLICT DO NOTHING`, [id]);
  const lock = await pool.query(`SELECT v FROM settings WHERE k='crewLock'`);
  SETTINGS.crewLock = lock.rowCount ? lock.rows[0].v === '1' : false;
  if (!SECRET) {
    const r = await pool.query(`SELECT v FROM settings WHERE k='secret'`);
    if (r.rowCount) SECRET = r.rows[0].v;
    else {
      SECRET = crypto.randomBytes(32).toString('hex');
      await pool.query(`INSERT INTO settings(k,v) VALUES('secret',$1)`, [SECRET]);
    }
  }
}

// ---- auth tokens: base64url(json).hmac
const sign = (payload) => {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${mac}`;
};
const verify = (tok) => {
  if (!tok || !tok.includes('.')) return null;
  const [body, mac] = tok.split('.');
  const want = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
};

const app = express();
app.disable('x-powered-by');
app.use(compression());
app.use(express.json({ limit: '100kb' }));

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
class HttpErr extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg) => { throw new HttpErr(400, msg); };
const clean = (s, max = 80) => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

async function isAdminId(id) {
  if (OWNER_IDS.includes(id)) return true;
  const r = await pool.query(`SELECT 1 FROM admins WHERE id=$1`, [id]);
  return r.rowCount > 0;
}

const auth = wrap(async (req, res, next) => {
  const h = req.get('authorization') || '';
  const u = verify(h.startsWith('Bearer ') ? h.slice(7) : '');
  if (!u) throw new HttpErr(401, 'Please sign in again.');
  const row = await pool.query(`SELECT name FROM users WHERE id=$1`, [u.id]);
  if (!row.rowCount && !OWNER_IDS.includes(u.id)) throw new HttpErr(401, 'Your crew account was removed. Ask an admin.');
  req.user = { id: u.id, name: row.rowCount ? row.rows[0].name : u.name };
  req.admin = await isAdminId(u.id);
  next();
});
const adminOnly = (req, res, next) => (req.admin ? next() : next(new HttpErr(403, 'Admins only.')));

const itemOut = (r) => ({
  code: r.code, name: r.name, cat: r.cat, home: r.home, status: r.status, loc: r.loc, holder: r.holder,
  lastTo: r.last_to, lastBy: r.last_by, lastAt: r.last_at ? Number(r.last_at) : null, cond: r.cond, notes: r.notes,
});
const logOut = (r) => ({
  id: r.id, t: Number(r.t), code: r.code, type: r.type, to: r.to_name, from: r.from_name, loc: r.loc,
  by: r.by_name, cond: r.cond, note: r.note, method: r.method || null,
});

async function state(req) {
  const [items, log, locs, roster] = await Promise.all([
    pool.query(`SELECT * FROM items`),
    pool.query(`SELECT * FROM log ORDER BY t DESC, id DESC LIMIT 1000`),
    pool.query(`SELECT name FROM locations ORDER BY sort`),
    pool.query(`SELECT name FROM roster ORDER BY name`),
  ]);
  const usersNames = await pool.query(`SELECT name FROM users`);
  const out = {
    me: { id: req.user.id, name: req.user.name, admin: req.admin },
    items: items.rows.map(itemOut),
    log: log.rows.map(logOut),
    locs: locs.rows.map(r => r.name),
    people: [...new Set([...roster.rows.map(r => r.name), ...usersNames.rows.map(r => r.name).filter(n => n !== 'Not signed in yet')])],
    ownerIds: OWNER_IDS,
    codePrefix: CODE_PREFIX,
  };
  if (req.admin) {
    const [users, admins] = await Promise.all([
      pool.query(`SELECT * FROM users ORDER BY seen DESC NULLS LAST`),
      pool.query(`SELECT id FROM admins`),
    ]);
    out.users = users.rows.map(u => ({ id: u.id, name: u.name, seen: u.seen ? Number(u.seen) : null }));
    out.adminIds = [...new Set([...OWNER_IDS, ...admins.rows.map(r => r.id)])];
    out.roster = roster.rows.map(r => r.name);
    out.settings = { ...SETTINGS };
  }
  return out;
}
const sendState = async (req, res, extra = {}) => res.json({ ...(await state(req)), ...extra });

async function remember(client, name) {
  await client.query(`INSERT INTO roster(name) SELECT $1::text WHERE NOT EXISTS (SELECT 1 FROM roster WHERE lower(name)=lower($1::text))`, [name]);
}
async function tx(fn) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}
async function getItem(c, code, lock) {
  const r = await c.query(`SELECT * FROM items WHERE code=$1${lock ? ' FOR UPDATE' : ''}`, [code]);
  return r.rows[0] || null;
}

// Check-in must be confirmed by scanning the item's own barcode, unless an admin overrides.
function verifyMethod(req, code) {
  const m = req.body.method;
  if (m === 'override') { if (!req.admin) throw new HttpErr(403, 'Only admins can override the scan.'); return 'override'; }
  if (m === 'scan' && String(req.body.scanned || '').trim().toUpperCase() === code) return 'scan';
  bad('Scan the item’s barcode to confirm.');
}

// ---------- routes
app.get('/api/health', (req, res) => res.json({ ok: true }));

app.post('/api/login', wrap(async (req, res) => {
  const name = clean(req.body.name, 60);
  const id = String(req.body.id || '').replace(/\D/g, '');
  if (name.split(' ').length < 2) bad('Enter your first and last name.');
  if (id.length < 1 || id.length > 7) bad('Enter your ID number (up to 7 digits).');
  const norm = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
  const ex = await pool.query(`SELECT name FROM users WHERE id=$1`, [id]);
  let finalName = name;
  if (ex.rowCount && ex.rows[0].name !== 'Not signed in yet') {
    if (SETTINGS.crewLock && norm(ex.rows[0].name) !== norm(name)) bad('That name and ID don’t match our crew list.');
    finalName = ex.rows[0].name; // admin-managed name wins
    await pool.query(`UPDATE users SET seen=$2 WHERE id=$1`, [id, Date.now()]);
  } else if (ex.rowCount) {
    await pool.query(`UPDATE users SET name=$2, seen=$3 WHERE id=$1`, [id, name, Date.now()]);
  } else {
    if (SETTINGS.crewLock && !OWNER_IDS.includes(id)) bad('That ID isn’t on the crew list. Ask an admin to add you.');
    await pool.query(`INSERT INTO users(id,name,seen) VALUES($1,$2,$3)`, [id, name, Date.now()]);
  }
  req.user = { id, name: finalName };
  req.admin = await isAdminId(id);
  await sendState(req, res, { token: sign({ id, name: finalName }) });
}));

app.get('/api/state', auth, wrap(async (req, res) => {
  pool.query(`UPDATE users SET seen=$2 WHERE id=$1`, [req.user.id, Date.now()]).catch(() => {});
  await sendState(req, res);
}));

app.post('/api/checkout', auth, wrap(async (req, res) => {
  const code = clean(req.body.code, 64).toUpperCase(), to = clean(req.body.to, 60);
  if (to.length < 2) bad('Enter who is getting it.');
  // Check-out doesn't need the scan; just record whether it was scanned.
  const method = req.body.method === 'scan' && String(req.body.scanned || '').trim().toUpperCase() === code ? 'scan' : null;
  const logId = await tx(async (c) => {
    const it = await getItem(c, code, true);
    if (!it) throw new HttpErr(404, `${code} isn't registered.`);
    const now = Date.now();
    await c.query(`UPDATE items SET status='out', holder=$2, last_to=$2, last_by=$3, last_at=$4 WHERE code=$1`, [code, to, req.user.name, now]);
    const r = await c.query(`INSERT INTO log(t,code,type,to_name,from_name,by_name,by_id,prev,method) VALUES($1,$2,'out',$3,$4,$5,$6,$7,$8) RETURNING id`,
      [now, code, to, it.status === 'out' ? it.holder : null, req.user.name, req.user.id, JSON.stringify(it), method]);
    await remember(c, to);
    return r.rows[0].id;
  });
  await sendState(req, res, { logId });
}));

app.post('/api/undo', auth, wrap(async (req, res) => {
  const logId = Number(req.body.logId);
  await tx(async (c) => {
    const r = await c.query(`SELECT * FROM log WHERE id=$1 FOR UPDATE`, [logId]);
    const e = r.rows[0];
    if (!e || !e.prev) bad('Nothing to undo.');
    if (e.by_id !== req.user.id && !req.admin) throw new HttpErr(403, 'You can only undo your own scans.');
    const later = await c.query(`SELECT 1 FROM log WHERE code=$1 AND id>$2 LIMIT 1`, [e.code, logId]);
    if (later.rowCount) bad('That item has changed since — undo it from the item page.');
    const p = e.prev;
    await c.query(`UPDATE items SET status=$2, loc=$3, holder=$4, last_to=$5, last_by=$6, last_at=$7, cond=$8, notes=$9 WHERE code=$1`,
      [e.code, p.status, p.loc, p.holder, p.last_to, p.last_by, p.last_at, p.cond, p.notes]);
    await c.query(`DELETE FROM log WHERE id=$1`, [logId]);
  });
  await sendState(req, res);
}));

app.post('/api/checkin', auth, wrap(async (req, res) => {
  const code = clean(req.body.code, 64).toUpperCase(), loc = clean(req.body.loc, 60);
  const cond = CONDS.includes(req.body.cond) ? req.body.cond : 'good';
  const note = cond === 'good' ? '' : clean(req.body.note, 300);
  if (!loc) bad('Pick where it is going.');
  const method = verifyMethod(req, code);
  await tx(async (c) => {
    const it = await getItem(c, code, true);
    if (!it) throw new HttpErr(404, `${code} isn't registered.`);
    const now = Date.now();
    await c.query(`UPDATE items SET status='in', holder=NULL, loc=$2, cond=$3, notes=CASE WHEN $3='good' THEN notes WHEN $4<>'' THEN $4 ELSE notes END WHERE code=$1`, [code, loc, cond, note]);
    await c.query(`INSERT INTO log(t,code,type,loc,from_name,by_name,by_id,cond,note,prev,method) VALUES($1,$2,'in',$3,$4,$5,$6,$7,$8,$9,$10)`,
      [now, code, loc, it.status === 'out' ? it.holder : null, req.user.name, req.user.id, cond, note, JSON.stringify(it), method]);
    await c.query(`INSERT INTO locations(name) SELECT $1::text WHERE NOT EXISTS (SELECT 1 FROM locations WHERE lower(name)=lower($1::text))`, [loc]);
  });
  await sendState(req, res);
}));

app.patch('/api/items/:code', auth, wrap(async (req, res) => {
  const code = String(req.params.code).toUpperCase();
  const it = await getItem(pool, code);
  if (!it) throw new HttpErr(404, 'Not found.');
  if (typeof req.body.notes === 'string') await pool.query(`UPDATE items SET notes=$2 WHERE code=$1`, [code, req.body.notes.slice(0, 1000)]);
  if (req.body.cond === 'good') {
    if (!req.admin) throw new HttpErr(403, 'Admins only.');
    await pool.query(`UPDATE items SET cond='good' WHERE code=$1`, [code]);
  }
  await sendState(req, res);
}));

// Admin edit: name, category, home location, and the barcode code itself.
app.put('/api/items/:code', auth, adminOnly, wrap(async (req, res) => {
  const code = String(req.params.code).toUpperCase();
  const name = clean(req.body.name, 60);
  if (!name) bad('Give the item a name.');
  const cat = CATS.includes(req.body.cat) ? req.body.cat : null;
  const home = clean(req.body.home, 60);
  const newCode = clean(req.body.code ?? code, 64).toUpperCase();
  if (!newCode) bad('The barcode can’t be empty.');
  const finalCode = await tx(async (c) => {
    const it = await getItem(c, code, true);
    if (!it) throw new HttpErr(404, 'That item no longer exists.');
    if (newCode !== code) {
      const ex = await getItem(c, newCode);
      if (ex) bad(`${newCode} is already ${ex.name}.`);
      await c.query(`UPDATE items SET code=$2 WHERE code=$1`, [code, newCode]);
      await c.query(`UPDATE log SET code=$2 WHERE code=$1`, [code, newCode]);
    }
    await c.query(`UPDATE items SET name=$2, cat=COALESCE($3, cat), home=COALESCE(NULLIF($4,''), home) WHERE code=$1`, [newCode, name, cat, home]);
    if (home) await c.query(`INSERT INTO locations(name) SELECT $1::text WHERE NOT EXISTS (SELECT 1 FROM locations WHERE lower(name)=lower($1::text))`, [home]);
    return newCode;
  });
  await sendState(req, res, { code: finalCode });
}));

app.delete('/api/items/:code', auth, adminOnly, wrap(async (req, res) => {
  const code = String(req.params.code).toUpperCase();
  await tx(async (c) => {
    const it = await getItem(c, code, true);
    if (!it) return;
    await c.query(`DELETE FROM items WHERE code=$1`, [code]);
    await c.query(`INSERT INTO log(t,code,type,by_name,by_id,note,loc) VALUES($1,$2,'delete',$3,$4,$5,$6)`, [Date.now(), code, req.user.name, req.user.id, it.name, it.status === 'out' ? null : it.loc]);
  });
  await sendState(req, res);
}));

async function nextCode(c) {
  const r = await c.query(`SELECT code FROM items`);
  let max = 0;
  r.rows.forEach(({ code }) => { const m = code.match(/(\d+)$/); if (m) max = Math.max(max, +m[1]); });
  return `${CODE_PREFIX}-${String(max + 1).padStart(3, '0')}`;
}

app.post('/api/items', auth, adminOnly, wrap(async (req, res) => {
  const name = clean(req.body.name, 60);
  const cat = CATS.includes(req.body.cat) ? req.body.cat : 'Supplies';
  const home = clean(req.body.home, 60) || SEED_LOCS[0];
  if (!name) bad('Give the item a name.');
  const code = await tx(async (c) => {
    await c.query(`LOCK TABLE items IN SHARE ROW EXCLUSIVE MODE`);
    const code = req.body.code ? clean(req.body.code, 64).toUpperCase() : await nextCode(c);
    if (!code) bad('Scan or type the existing barcode.');
    const ex = await getItem(c, code);
    if (ex) bad(`${code} is already ${ex.name}.`);
    const now = Date.now();
    await c.query(`INSERT INTO items(code,name,cat,home,status,loc,cond,notes,created_at) VALUES($1,$2,$3,$4,'in',$4,'good','',$5)`, [code, name, cat, home, now]);
    await c.query(`INSERT INTO log(t,code,type,loc,by_name,by_id) VALUES($1,$2,'create',$3,$4,$5)`, [now, code, home, req.user.name, req.user.id]);
    return code;
  });
  await sendState(req, res, { created: code });
}));

app.post('/api/locations', auth, adminOnly, wrap(async (req, res) => {
  const n = clean(req.body.name, 60);
  if (!n) bad('Enter a name for the place.');
  const ex = await pool.query(`SELECT name FROM locations WHERE lower(name)=lower($1)`, [n]);
  if (ex.rowCount) bad(`${ex.rows[0].name} is already a place.`);
  await pool.query(`INSERT INTO locations(name) VALUES($1)`, [n]);
  await sendState(req, res);
}));

// Rename a place everywhere it's used (current location, home, and history).
app.patch('/api/locations', auth, adminOnly, wrap(async (req, res) => {
  const from = clean(req.body.from, 60), to = clean(req.body.to, 60);
  if (!to) bad('Enter a name for the place.');
  await tx(async (c) => {
    const dup = await c.query(`SELECT name FROM locations WHERE lower(name)=lower($1) AND name<>$2`, [to, from]);
    if (dup.rowCount) bad(`${dup.rows[0].name} is already a place.`);
    const r = await c.query(`UPDATE locations SET name=$2 WHERE name=$1`, [from, to]);
    if (!r.rowCount) await c.query(`INSERT INTO locations(name) VALUES($1) ON CONFLICT DO NOTHING`, [to]);
    await c.query(`UPDATE items SET loc=$2 WHERE loc=$1`, [from, to]);
    await c.query(`UPDATE items SET home=$2 WHERE home=$1`, [from, to]);
    await c.query(`UPDATE log SET loc=$2 WHERE loc=$1`, [from, to]);
  });
  await sendState(req, res);
}));

// Delete a place. Items there (or whose home it is) move to ?moveTo=.
app.delete('/api/locations/:name', auth, adminOnly, wrap(async (req, res) => {
  const name = String(req.params.name), moveTo = clean(req.query.moveTo, 60);
  await tx(async (c) => {
    const used = await c.query(`SELECT count(*)::int n FROM items WHERE (status='in' AND loc=$1) OR home=$1`, [name]);
    if (used.rows[0].n) {
      if (!moveTo || moveTo === name) bad('Pick where its items should go.');
      const ok = await c.query(`SELECT 1 FROM locations WHERE name=$1`, [moveTo]);
      if (!ok.rowCount) bad(`${moveTo} isn’t a place.`);
      await c.query(`UPDATE items SET loc=$2 WHERE loc=$1`, [name, moveTo]);
      await c.query(`UPDATE items SET home=$2 WHERE home=$1`, [name, moveTo]);
    }
    await c.query(`DELETE FROM locations WHERE name=$1`, [name]);
  });
  await sendState(req, res);
}));

app.post('/api/admins/:id/toggle', auth, adminOnly, wrap(async (req, res) => {
  const id = String(req.params.id).replace(/\D/g, '');
  if (OWNER_IDS.includes(id)) bad(`${id} is a permanent admin`);
  const has = await pool.query(`SELECT 1 FROM admins WHERE id=$1`, [id]);
  if (has.rowCount) {
    const n = await pool.query(`SELECT count(*)::int n FROM admins`);
    if (n.rows[0].n <= 1) bad('There has to be at least one admin');
    await pool.query(`DELETE FROM admins WHERE id=$1`, [id]);
  } else await pool.query(`INSERT INTO admins(id) VALUES($1)`, [id]);
  await sendState(req, res);
}));
app.post('/api/admins', auth, adminOnly, wrap(async (req, res) => {
  const id = String(req.body.id || '').replace(/\D/g, '');
  if (id.length < 1 || id.length > 7) bad('IDs are up to 7 digits');
  await pool.query(`INSERT INTO admins(id) VALUES($1) ON CONFLICT DO NOTHING`, [id]);
  await pool.query(`INSERT INTO users(id,name,seen) VALUES($1,'Not signed in yet',NULL) ON CONFLICT DO NOTHING`, [id]);
  await sendState(req, res);
}));

// ---------- people management (admins)
const NAME_COLS = [['items', 'holder'], ['items', 'last_to'], ['items', 'last_by'], ['log', 'to_name'], ['log', 'from_name'], ['log', 'by_name']];
async function renameEverywhere(c, from, to) {
  if (!from || from === to) return;
  for (const [t, col] of NAME_COLS) await c.query(`UPDATE ${t} SET ${col}=$2 WHERE ${col}=$1`, [from, to]);
}
const fullName = (n) => { const v = clean(n, 60); if (v.length < 2) bad('Enter a name.'); return v; };
const crewName = (n) => { const v = fullName(n); if (v.split(' ').length < 2) bad('Enter a first and last name.'); return v; };
const crewId = (x) => { const v = String(x || '').replace(/\D/g, ''); if (v.length < 1 || v.length > 7) bad('IDs are 1–7 digits.'); return v; };

app.post('/api/crew', auth, adminOnly, wrap(async (req, res) => {
  const name = crewName(req.body.name), id = crewId(req.body.id);
  await tx(async (c) => {
    const ex = await c.query(`SELECT name FROM users WHERE id=$1`, [id]);
    if (ex.rowCount && ex.rows[0].name !== 'Not signed in yet') bad(`ID ${id} already belongs to ${ex.rows[0].name}.`);
    await c.query(`INSERT INTO users(id,name,seen) VALUES($1,$2,NULL) ON CONFLICT (id) DO UPDATE SET name=$2`, [id, name]);
    if (req.body.admin) await c.query(`INSERT INTO admins(id) VALUES($1) ON CONFLICT DO NOTHING`, [id]);
  });
  await sendState(req, res);
}));

app.patch('/api/crew/:id', auth, adminOnly, wrap(async (req, res) => {
  const oldId = String(req.params.id);
  await tx(async (c) => {
    const ex = await c.query(`SELECT * FROM users WHERE id=$1 FOR UPDATE`, [oldId]);
    if (!ex.rowCount) throw new HttpErr(404, 'Crew member not found.');
    const cur = ex.rows[0];
    const name = req.body.name != null ? crewName(req.body.name) : cur.name;
    const id = req.body.id != null ? crewId(req.body.id) : oldId;
    if (id !== oldId) {
      if (OWNER_IDS.includes(oldId)) bad(`${oldId} is a permanent admin ID and can’t be changed.`);
      const taken = await c.query(`SELECT name FROM users WHERE id=$1`, [id]);
      if (taken.rowCount) bad(`ID ${id} already belongs to ${taken.rows[0].name}.`);
      await c.query(`UPDATE users SET id=$2 WHERE id=$1`, [oldId, id]);
      const wasAdmin = await c.query(`DELETE FROM admins WHERE id=$1 RETURNING id`, [oldId]);
      if (wasAdmin.rowCount) await c.query(`INSERT INTO admins(id) VALUES($1) ON CONFLICT DO NOTHING`, [id]);
      await c.query(`UPDATE log SET by_id=$2 WHERE by_id=$1`, [oldId, id]);
    }
    if (name !== cur.name) {
      await c.query(`UPDATE users SET name=$2 WHERE id=$1`, [id, name]);
      if (cur.name !== 'Not signed in yet') await renameEverywhere(c, cur.name, name);
    }
  });
  await sendState(req, res);
}));

app.delete('/api/crew/:id', auth, adminOnly, wrap(async (req, res) => {
  const id = String(req.params.id);
  if (OWNER_IDS.includes(id)) bad(`${id} is a permanent admin and can’t be removed.`);
  if (id === req.user.id) bad('You can’t remove yourself.');
  await tx(async (c) => {
    const isAdm = await c.query(`SELECT 1 FROM admins WHERE id=$1`, [id]);
    if (isAdm.rowCount) {
      const n = await c.query(`SELECT count(*)::int n FROM admins`);
      if (n.rows[0].n <= 1) bad('There has to be at least one admin');
      await c.query(`DELETE FROM admins WHERE id=$1`, [id]);
    }
    await c.query(`DELETE FROM users WHERE id=$1`, [id]);
  });
  await sendState(req, res);
}));

app.post('/api/settings', auth, adminOnly, wrap(async (req, res) => {
  if (typeof req.body.crewLock === 'boolean') {
    SETTINGS.crewLock = req.body.crewLock;
    await pool.query(`INSERT INTO settings(k,v) VALUES('crewLock',$1) ON CONFLICT (k) DO UPDATE SET v=$1`, [SETTINGS.crewLock ? '1' : '0']);
  }
  await sendState(req, res);
}));

app.post('/api/roster', auth, adminOnly, wrap(async (req, res) => {
  const name = fullName(req.body.name);
  const ex = await pool.query(`SELECT 1 FROM roster WHERE lower(name)=lower($1)`, [name]);
  if (ex.rowCount) bad(`${name} is already on the list.`);
  await pool.query(`INSERT INTO roster(name) VALUES($1)`, [name]);
  await sendState(req, res);
}));

app.patch('/api/roster', auth, adminOnly, wrap(async (req, res) => {
  const from = clean(req.body.from, 60), to = fullName(req.body.to);
  await tx(async (c) => {
    const dup = await c.query(`SELECT name FROM roster WHERE lower(name)=lower($1) AND name<>$2`, [to, from]);
    if (dup.rowCount) bad(`${dup.rows[0].name} is already on the list.`);
    const r = await c.query(`UPDATE roster SET name=$2 WHERE name=$1`, [from, to]);
    if (!r.rowCount) await c.query(`INSERT INTO roster(name) VALUES($1) ON CONFLICT DO NOTHING`, [to]);
    await renameEverywhere(c, from, to);
  });
  await sendState(req, res);
}));

app.delete('/api/roster/:name', auth, adminOnly, wrap(async (req, res) => {
  await pool.query(`DELETE FROM roster WHERE name=$1`, [String(req.params.name)]);
  await sendState(req, res);
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// ---------- static PWA
const dist = path.join(__dirname, '..', 'dist');
app.use(express.static(dist, {
  setHeaders(res, p) {
    if (p.endsWith('sw.js') || p.endsWith('.html') || p.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
    else if (p.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  },
}));
app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));

app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong. Try again.' : err.message });
});

const boot = async () => {
  for (let i = 0; ; i++) {
    try { await migrate(); break; }
    catch (e) { if (i > 10) throw e; console.log('DB not ready, retrying…', e.message); await new Promise(r => setTimeout(r, 2000)); }
  }
  app.listen(PORT, () => console.log(`ATHS Stage Crew listening on ${PORT}`));
};
boot();
