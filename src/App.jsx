import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getToken, setToken } from './api.js';
import { bars, SIZES, saveLabel, printLabels } from './label.js';
import Scanner from './Scanner.jsx';

const DESK_Q = '(min-width: 900px)';
function useDesk() {
  const [d, setD] = useState(() => window.matchMedia(DESK_Q).matches);
  useEffect(() => { const m = window.matchMedia(DESK_Q), f = () => setD(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return d;
}

const CATS = ['Audio', 'Comms', 'Lighting', 'Props', 'Costumes', 'Effects', 'Tools', 'Supplies'];
const COND = { good: 'Good', repair: 'Needs repair', missing: 'Missing parts' };
const THEME_KEY = 'atsc-theme';

const ini = (n) => String(n || '').split(/\s+/).filter(Boolean).map(x => x[0]).join('').slice(0, 2).toUpperCase();
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
function fmt(t) {
  if (!t) return '';
  const d = new Date(t), now = new Date();
  if (Date.now() - t < 60000) return 'Just now';
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 864e5);
  if (diff === 0) return 'Today ' + time;
  if (diff === 1) return 'Yesterday ' + time;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + time;
}

// ---------- small presentational pieces
const Bars = ({ list, style }) => (
  <div style={{ display: 'flex', ...style }}>{list.map((b, i) => <div key={i} style={{ width: b.w, background: b.bg, borderRadius: 1 }} />)}</div>
);
function Seg({ opts, value, onPick, cols, h, small }) {
  return (
    <div className="seg" style={{ gridTemplateColumns: `repeat(${cols || opts.length},1fr)` }}>
      {opts.map(o => (
        <button key={o.key} className={o.key === value ? 'on' : ''} style={{ height: h || 34, fontSize: small ? 12 : 13 }} onClick={() => onPick(o.key)}>
          {o.icon && <i className={o.icon} />}{o.label}
        </button>
      ))}
    </div>
  );
}
const Chip = ({ on, children, onClick, sm, style }) => <button className={`chip${on ? ' on' : ''}${sm ? ' sm' : ''}`} style={style} onClick={onClick}>{children}</button>;

function LogRow({ e, items, short }) {
  const it = items.find(i => i.code === e.code), name = it ? it.name : e.code;
  const flag = e.cond && e.cond !== 'good' ? ` · ${COND[e.cond]}` : '';
  let r;
  if (e.type === 'out') r = { bg: 'var(--act)', c: 'var(--aci)', icon: 'ph ph-arrow-up-right', title: `${name} → ${e.to}`, short: `Checked out to ${e.to}${e.from ? ' from ' + e.from : ''}`, sub: `by ${e.by} · ${fmt(e.t)}` };
  else if (e.type === 'in') r = { bg: 'var(--bg)', c: 'var(--ink)', icon: 'ph ph-arrow-down-left', title: `${name} in · ${e.loc}${flag}`, short: `Checked in to ${e.loc}${e.from ? ' from ' + e.from : ''}${flag}`, sub: `by ${e.by} · ${fmt(e.t)}${e.note ? ' · “' + e.note + '”' : ''}` };
  else if (e.type === 'delete') r = { bg: 'transparent', c: 'var(--aci)', icon: 'ph ph-trash', title: `${e.note || e.code} deleted`, short: 'Item deleted', sub: `${e.code} · by ${e.by} · ${fmt(e.t)}` };
  else r = { bg: 'transparent', c: 'var(--ink)', icon: 'ph ph-tag', title: `${name} tagged · ${e.loc}`, short: `Tagged, home is ${e.loc}`, sub: `by ${e.by} · ${fmt(e.t)}` };
  if (e.method === 'override') r.sub += ' · admin override';
  return (
    <div className="log-row">
      <div className="log-ic" style={{ background: r.bg, color: r.c }}><i className={r.icon} /></div>
      <div style={{ minWidth: 0 }}><div style={{ fontSize: 14 }}>{short ? r.short : r.title}</div><div style={{ fontSize: 12, color: 'var(--fnt)', marginTop: 2 }}>{r.sub.replace(' · admin override', '')}{e.method === 'override' && <span style={{ color: 'var(--aci)', fontWeight: 500 }}> · <i className="ph ph-shield-check" /> admin override</span>}</div></div>
    </div>
  );
}

function statusOf(i) {
  const out = i.status === 'out';
  return {
    text: out ? `Checked out to ${i.holder}` : `In ${i.loc}`,
    sub: out ? `since ${fmt(i.lastAt)} · by ${i.lastBy}` : (i.lastTo ? `Last out to ${i.lastTo} · ${fmt(i.lastAt)}` : 'Never checked out'),
    icon: out ? 'ph ph-user' : 'ph ph-map-pin', color: out ? 'var(--ac)' : 'var(--ink)',
    bg: out ? 'var(--act)' : 'var(--bg)', bd: out ? 'var(--ac)' : 'var(--hr)',
  };
}
function StatusCard({ item }) {
  const s = statusOf(item);
  return (
    <div style={{ padding: 14, borderRadius: 'var(--radius-lg)', background: s.bg, boxShadow: `0 0 0 1px ${s.bd}`, display: 'flex', gap: 12, alignItems: 'center' }}>
      <div style={{ width: 40, height: 40, flex: 'none', borderRadius: 999, background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, color: s.color }}><i className={s.icon} /></div>
      <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 16, fontWeight: 500 }}>{s.text}</div><div style={{ fontSize: 13, color: 'var(--mut)', marginTop: 2 }}>{s.sub}</div></div>
    </div>
  );
}
function LabelPreview({ name, code, size }) {
  const [lw, lh] = SIZES[size];
  return (
    <div className="label-prev" style={{ aspectRatio: `${lw} / ${lh}` }}>
      <div className="ln">{name}</div>
      <Bars list={bars(code)} style={{ flex: 1, minHeight: 0, padding: '0 4%' }} />
      <div className="lc" style={{ textAlign: 'center' }}>{code}</div>
    </div>
  );
}

// ======================================================================
export default function App() {
  const [data, setData] = useState(null);
  const desk = useDesk();
  const deskRef = useRef(desk); deskRef.current = desk;
  const [booting, setBooting] = useState(!!getToken());
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem(THEME_KEY) || 'dark'; } catch { return 'dark'; } });
  const [ui, setUiRaw] = useState({
    screen: 'home', prev: 'home',
    loginName: '', loginId: '', loginErr: '', busy: false,
    mode: 'any', manual: '', sheet: null, scanned: null, action: null, outTo: '',
    inLoc: '', inCustom: '', inCond: 'good', inNote: '', lastInLoc: '',
    batchTo: '', batch: [], personDraft: '', pendingCode: null,
    invQuery: '', invFilter: 'all', detail: null, notesDraft: null,
    newName: '', newCat: 'Audio', newLoc: '', newMode: 'gen', newCode: '', newErr: '', created: null, labelSize: '50x30',
    adminTab: 'items', adminFilter: 'all', newLocName: '', locErr: '', placeQuery: '', placeEdit: null, logQuery: '', logPerson: '', grantId: '',
    crewQuery: '', newCrewName: '', newCrewId: '', newCrewAdmin: false, crewErr: '', actorQuery: '', newActorName: '', actorErr: '', edit: null, itemEdit: null, verified: null, verify: null,
    toast: null,
  });
  const set = useCallback((p) => setUiRaw(s => ({ ...s, ...(typeof p === 'function' ? p(s) : p) })), []);
  const uiRef = useRef(ui); uiRef.current = ui;
  const dataRef = useRef(data); dataRef.current = data;
  const toastT = useRef(null);

  useEffect(() => { try { localStorage.setItem(THEME_KEY, theme); } catch {} document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'dark' ? '#161826' : '#f3f5fe'); }, [theme]);

  const toast = useCallback((msg) => { clearTimeout(toastT.current); set({ toast: msg }); toastT.current = setTimeout(() => set({ toast: null }), 2600); }, [set]);
  const logout = useCallback(() => { setToken(null); setData(null); set({ screen: 'home', loginName: '', loginId: '', batchTo: '', batch: [], sheet: null }); }, [set]);

  // Run a server call; replace state with the response.
  const run = useCallback(async (path, opts) => {
    try { const r = await api(path, opts); if (r && r.items) setData(r); return r; }
    catch (e) { if (e.status === 401) logout(); else toast(e.message); return null; }
  }, [logout, toast]);

  const refresh = useCallback(() => getToken() && run('/state'), [run]);
  useEffect(() => { if (getToken()) refresh().finally(() => setBooting(false)); }, [refresh]);
  useEffect(() => {
    const iv = setInterval(() => { if (document.visibilityState === 'visible' && dataRef.current) refresh(); }, 15000);
    const vis = () => { if (document.visibilityState === 'visible' && dataRef.current) refresh(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', vis); };
  }, [refresh]);

  // USB / Bluetooth barcode scanners type the code fast and press Enter. Catch that anywhere outside a text field.
  const wedgeScan = useRef(null);
  useEffect(() => {
    let buf = '', lastT = 0;
    const onKey = (e) => {
      if (e.key === 'Escape') { const s = uiRef.current; if (s.sheet) set({ sheet: null, pendingCode: null }); else if (s.detail && deskRef.current) set({ detail: null, notesDraft: null }); return; }
      const el = document.activeElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const now = performance.now();
      if (now - lastT > 80) buf = '';
      lastT = now;
      if (e.key === 'Enter') { if (buf.length >= 3 && wedgeScan.current) { e.preventDefault(); wedgeScan.current(buf); } buf = ''; return; }
      if (e.key.length === 1) buf += e.key;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const items = data ? data.items : [];
  const admin = !!(data && data.me.admin);
  const me = data ? data.me : null;
  const find = useCallback((c) => (dataRef.current ? dataRef.current.items.find(i => i.code === c) : null), []);
  const people = useMemo(() => data ? [...new Set(data.people)].sort((a, b) => a.localeCompare(b)) : [], [data]);

  // ---------- navigation
  const go = (screen) => set(s => ({ screen, sheet: null, detail: deskRef.current ? null : s.detail, created: screen === 'new' ? null : s.created }));
  const openScan = (mode) => set(s => ({ screen: 'scan', detail: deskRef.current ? null : s.detail, mode, manual: '', sheet: mode === 'out' && !s.batchTo ? 'person' : null, personDraft: '' }));
  const setMode = (mode) => set(s => ({ mode, sheet: mode === 'out' && !s.batchTo ? 'person' : null, personDraft: '' }));
  // Phone: detail is its own screen. Desktop: it opens as a side panel over the current screen.
  const openDetail = (code) => set(s => deskRef.current
    ? { detail: code, notesDraft: null, sheet: null, screen: s.screen === 'detail' ? (s.prev || 'inventory') : s.screen }
    : { detail: code, notesDraft: null, prev: s.screen === 'detail' ? s.prev : s.screen, screen: 'detail', sheet: null });
  const closeDetail = () => set({ detail: null, notesDraft: null });
  const openItemSheet = (code, action, viaScan = false) => {
    const it = find(code);
    set(s => ({ sheet: 'item', scanned: code, action, verified: viaScan ? code : null, outTo: '', inLoc: s.lastInLoc || (it && (it.home || it.loc)) || '', inCustom: '', inCond: (it && it.cond) || 'good', inNote: (it && it.cond !== 'good' && it.notes) || '' }));
  };

  // ---------- scanning
  // ---- 2-step check: every check-out / check-in needs the item's own barcode scanned (or an admin override).
  const sendCheckout = (code, to, method) => run('/checkout', { method: 'POST', body: { code, to, method, scanned: method === 'scan' ? code : undefined } });
  const sendCheckin = (code, loc, cond, note, method) => run('/checkin', { method: 'POST', body: { code, loc, cond, note, method, scanned: method === 'scan' ? code : undefined } });
  const needScan = (pending) => set({ sheet: 'verify', verify: { ...pending, err: '' } });
  const checkoutBatch = async (code, to, reassigned, method = 'scan') => {
    const it = find(code);
    const r = await sendCheckout(code, to, method);
    if (!r) return;
    set(s => ({ batch: [{ code, name: it.name, logId: r.logId }, ...s.batch], sheet: null, verify: null }));
    toast(`${reassigned ? `${it.name} reassigned to ${to}` : `${it.name} → ${to}`}${method === 'override' ? ' · override' : ''}`);
  };
  const runPending = async (p, method) => {
    const it = find(p.code);
    if (!it) return set({ sheet: null, verify: null });
    if (p.type === 'batch') return checkoutBatch(p.code, p.to, p.reassigned, method);
    if (p.type === 'out') {
      if (await sendCheckout(p.code, p.to, method)) { set({ sheet: null, verify: null }); toast(`${it.name} → ${p.to}${method === 'override' ? ' · override' : ''}`); }
      return;
    }
    if (await sendCheckin(p.code, p.loc, p.cond, p.note, method)) {
      set(s => ({ sheet: null, verify: null, lastInLoc: s.mode === 'in' ? p.loc : s.lastInLoc }));
      toast(`${it.name} → ${p.loc}${p.cond !== 'good' ? ' · flagged' : ''}${method === 'override' ? ' · override' : ''}`);
    }
  };
  const handleVerifyScan = (raw) => {
    const code = String(raw || '').trim().toUpperCase(), v = uiRef.current.verify;
    if (!v || !code) return;
    if (navigator.vibrate) try { navigator.vibrate(40); } catch {}
    if (code !== v.code) {
      const other = find(code);
      return set({ verify: { ...v, err: `That’s ${other ? `${other.name} (${code})` : code}, not this item. Scan the ${v.code} tag.` } });
    }
    runPending(v, 'scan');
  };
  const doScan = (raw, source = 'scan') => {
    const code = String(raw || '').trim().toUpperCase();
    if (!code) return;
    const viaScan = source === 'scan';
    if (viaScan && navigator.vibrate) try { navigator.vibrate(40); } catch {}
    const s = uiRef.current, it = find(code);
    set({ manual: '' });
    if (!it) return set({ sheet: 'item', scanned: code, action: null, verified: null });
    if (s.mode === 'out') {
      if (!s.batchTo) return set({ sheet: 'person', pendingCode: code, pendingViaScan: viaScan, personDraft: '' });
      if (it.status === 'out' && it.holder === s.batchTo) return toast(`${it.name} is already with ${s.batchTo}`);
      if (it.status === 'out') return set({ sheet: 'item', scanned: code, action: 'conflict', verified: viaScan ? code : null });
      return viaScan ? checkoutBatch(code, s.batchTo) : needScan({ type: 'batch', code, to: s.batchTo });
    }
    openItemSheet(code, s.mode === 'in' ? 'in' : 'lookup', viaScan);
  };
  const onCameraScan = (code) => {
    const s = uiRef.current;
    if (s.sheet === 'verify') return handleVerifyScan(code);
    if (s.sheet === 'scancode') { set({ newCode: code.toUpperCase(), sheet: null }); if (navigator.vibrate) try { navigator.vibrate(40); } catch {} return; }
    doScan(code);
  };
  wedgeScan.current = dataRef.current ? (code) => {
    const s = uiRef.current;
    if (s.sheet === 'verify') return handleVerifyScan(code);
    if (s.sheet === 'item') {
      if (code.toUpperCase() === s.scanned) { set({ verified: s.scanned }); toast('Tag scanned ✓'); }
      return;
    }
    if (s.sheet === 'scancode' || s.sheet === 'person') { if (s.sheet === 'scancode') onCameraScan(code); return; }
    if (s.screen === 'new' && s.newMode === 'existing') { set({ newCode: code.toUpperCase() }); return; }
    if (s.screen !== 'scan' && !s.batchTo && s.mode !== 'any') { uiRef.current = { ...s, mode: 'any' }; set({ mode: 'any' }); }
    doScan(code);
  } : null;
  const startBatch = () => {
    const name = ui.personDraft.trim().replace(/\s+/g, ' ');
    if (name.length < 2) return;
    const pending = ui.pendingCode;
    set({ batchTo: name, batch: [], sheet: null, pendingCode: null, mode: 'out', screen: 'scan' });
    uiRef.current = { ...uiRef.current, batchTo: name, mode: 'out', sheet: null };
    if (pending) doScan(pending, ui.pendingViaScan ? 'scan' : 'manual');
  };
  const finishBatch = () => {
    const n = ui.batch.length;
    if (n) toast(`${n} item${n > 1 ? 's' : ''} checked out to ${ui.batchTo}`);
    set({ batchTo: '', batch: [], mode: 'any' });
  };
  const undoBatch = async (rec) => {
    const r = await run('/undo', { method: 'POST', body: { logId: rec.logId } });
    if (r) set(s => ({ batch: s.batch.filter(b => b !== rec) }));
  };
  const confirmOut = async () => {
    const it = find(ui.scanned), to = ui.outTo.trim();
    if (!it || to.length < 2) return;
    const p = { type: 'out', code: it.code, to };
    if (ui.verified === it.code) runPending(p, 'scan'); else needScan(p);
  };
  const confirmIn = async () => {
    const it = find(ui.scanned), loc = ui.inCustom.trim() || ui.inLoc;
    if (!it || !loc) return;
    const p = { type: 'in', code: it.code, loc, cond: ui.inCond, note: ui.inNote, move: it.status === 'in' };
    if (ui.verified === it.code) runPending(p, 'scan'); else needScan(p);
  };

  // ---------- login
  const doLogin = async () => {
    const name = ui.loginName.trim().replace(/\s+/g, ' '), id = ui.loginId;
    if (name.split(' ').length < 2) return set({ loginErr: 'Enter your first and last name.' });
    if (id.length < 1 || id.length > 7) return set({ loginErr: 'Enter your ID number (up to 7 digits).' });
    set({ busy: true, loginErr: '' });
    try {
      const r = await api('/login', { method: 'POST', body: { name, id } });
      setToken(r.token); setData(r); set({ screen: 'home', busy: false });
    } catch (e) { set({ loginErr: e.message, busy: false }); }
  };

  // ---------- new tag
  const nextCode = () => {
    const pre = (data && data.codePrefix) || 'ATSC';
    let max = 0;
    items.forEach(i => { const m = i.code.match(/(\d+)$/); if (m) max = Math.max(max, +m[1]); });
    return `${pre}-${String(max + 1).padStart(3, '0')}`;
  };
  const newLoc = ui.newLoc || (data && data.locs[0]) || '';
  const createItem = async () => {
    const name = ui.newName.trim();
    if (!name) return set({ newErr: 'Give the item a name.' });
    if (ui.newMode === 'existing' && !ui.newCode.trim()) return set({ newErr: 'Scan or type the existing barcode.' });
    try {
      const r = await api('/items', { method: 'POST', body: { name, cat: ui.newCat, home: newLoc, code: ui.newMode === 'existing' ? ui.newCode.trim().toUpperCase() : undefined } });
      setData(r); set({ created: r.created, newErr: '' });
    } catch (e) { set({ newErr: e.message }); }
  };
  const doSaveLabel = async (it) => {
    const how = await saveLabel(it, ui.labelSize);
    if (how === 'downloaded') toast(`Saved ${it.code} label (${ui.labelSize.replace('x', ' × ')} mm)`);
  };
  const doPrint = async (list) => { if (!list.length) return toast('No items to print'); await printLabels(list, ui.labelSize); };
  const copyCode = async (code) => { try { await navigator.clipboard.writeText(code); } catch {} toast(`Copied ${code}`); };

  // ================================================================ RENDER
  if (booting) return <div data-app="1" data-theme={theme} className="page"><div className="phone" /></div>;

  const themeBtn = <button className="icon-btn" title="Light / dark" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><i className={theme === 'dark' ? 'ph ph-sun' : 'ph ph-moon'} /></button>;

  if (!data) {
    return (
      <div data-app="1" data-theme={theme} className="page"><div className={`phone${desk ? ' desk' : ''}`}>
        <div className="scroll" style={{ display: 'flex', flexDirection: 'column', padding: desk ? '6vh max(16px, calc(50% - 220px)) 32px' : 16, gap: 16, background: desk ? 'radial-gradient(60% 55% at 0% 0%, var(--glow) 0%, transparent 70%)' : 'radial-gradient(130% 55% at 0% 0%, var(--glow) 0%, transparent 70%)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><div style={{ width: 40, height: 40, borderRadius: 12, boxShadow: '0 0 0 1px var(--ac)', color: 'var(--aci)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}><i className="ph ph-barcode" /></div><span style={{ fontSize: 13, fontWeight: 500, color: 'var(--mut)' }}>ATHS Stage Crew</span></div>
            {themeBtn}
          </div>
          <div style={{ padding: '28px 4px 8px' }}>
            <Bars list={bars('ATHS-CREW', 'var(--aci)')} style={{ height: 44, width: '62%', opacity: .9 }} />
            <h1 style={{ margin: '22px 0 0', fontSize: 40, lineHeight: 1.05, fontWeight: 500, letterSpacing: '-.03em' }}>Scan it.<br />Lend it.<br /><span style={{ color: 'var(--aci)' }}>Find it.</span></h1>
            <p style={{ margin: '12px 0 0', color: 'var(--mut)', fontSize: 15, lineHeight: 1.45, maxWidth: 280, textWrap: 'pretty' }}>Gear tracking for the Addison Trail High School Stage Crew.</p>
          </div>
          <form className="card" style={{ padding: 16, gap: 14, boxShadow: 'var(--shadow-md)' }} onSubmit={(e) => { e.preventDefault(); doLogin(); }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span className="lbl">Full name</span>
              <input className="input" value={ui.loginName} onChange={e => set({ loginName: e.target.value })} placeholder="First and last name" autoComplete="name" /></label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span className="lbl">ID number</span>
              <input className="input mono" value={ui.loginId} onChange={e => set({ loginId: e.target.value.replace(/\D/g, '').slice(0, 7) })} placeholder="Up to 7 digits" inputMode="numeric" style={{ letterSpacing: '.24em' }} /></label>
            {ui.loginErr && <div className="err"><i className="ph ph-warning-circle" />{ui.loginErr}</div>}
            <button className="btn-p" type="submit" disabled={ui.busy}>Sign in<i className="ph ph-arrow-right" /></button>
          </form>
          <div style={{ flex: 1 }} />
          <div style={{ fontSize: 12, color: 'var(--fnt)', lineHeight: 1.5, padding: '0 4px' }}>Sign in with your student or staff ID. Tip: add this app to your home screen.</div>
        </div>
      </div></div>
    );
  }

  const scr = desk && ui.screen === 'detail' ? (ui.prev || 'inventory') : ui.screen;
  const PX = desk ? 'max(32px, calc((100% - 1120px) / 2))' : '16px';
  const outs = items.filter(i => i.status === 'out').sort((a, b) => b.lastAt - a.lastAt);
  const inBatch = ui.mode === 'out' && !!ui.batchTo;

  // ---------------- screens
  let body = null;
  if (scr === 'home') {
    body = (
      <div className="scroll" style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: `${desk ? 28 : 14}px ${PX} 20px` }}>
        {desk && <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}><div><div style={{ fontSize: 13, color: 'var(--mut)' }}>ATHS Stage Crew</div><h1 className="h" style={{ marginTop: 4 }}>Hi, {me.name.split(' ')[0]}</h1></div><span style={{ fontSize: 13, color: 'var(--mut)' }}>{items.length} tags · {data.locs.length} places</span></div>}
        {!desk && <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 42, height: 42, flex: 'none', borderRadius: 999, background: 'var(--act)', boxShadow: '0 0 0 1px var(--ac)', color: 'var(--onac)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 500, fontSize: 14 }}>{ini(me.name)}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, color: 'var(--mut)' }}>ATHS Stage Crew</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ fontSize: 18, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{me.name}</span>
              {admin && <span style={{ fontSize: 11, fontWeight: 500, padding: '2px 8px', borderRadius: 999, background: 'var(--act)', color: 'var(--onac)' }}>Admin</span>}</div>
          </div>
          {themeBtn}
          <button className="icon-btn" title="Sign out" onClick={logout}><i className="ph ph-sign-out" /></button>
        </div>}
        <div className={desk ? 'home-grid' : 'contents'}><div className={desk ? 'col' : 'contents'}>
        <button onClick={() => openScan('any')} style={{ flex: 'none', textAlign: 'left', padding: 18, border: '1px solid var(--ac)', borderRadius: 22, background: 'radial-gradient(120% 100% at 100% 0%, var(--glow) 0%, var(--act) 55%, var(--sf) 100%)', color: 'var(--ink)', display: 'flex', flexDirection: 'column', gap: 18, boxShadow: '0 10px 30px -10px color-mix(in srgb,var(--ac) 45%,transparent)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}><span style={{ fontSize: 12, fontWeight: 500, color: 'var(--onac)', padding: '4px 10px', borderRadius: 999, boxShadow: '0 0 0 1px var(--ach)' }}>Camera</span><span style={{ width: 36, height: 36, borderRadius: 999, background: 'var(--bg)', color: 'var(--aci)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}><i className="ph ph-arrow-up-right" /></span></div>
          <div style={{ position: 'relative', width: '100%' }}>
            <Bars list={bars('SCAN-GEAR', 'var(--aci)')} style={{ height: 56, width: '100%', opacity: .85 }} />
            <div style={{ position: 'absolute', top: -6, bottom: -6, width: 3, background: 'var(--color-accent-200)', borderRadius: 2, boxShadow: '0 0 14px 3px color-mix(in srgb, var(--ac) 70%, transparent)', animation: 'sweep 2.4s ease-in-out infinite alternate' }} />
          </div>
          <div><div style={{ fontSize: 30, fontWeight: 500, letterSpacing: '-.02em', lineHeight: 1 }}>Scan a tag</div><div style={{ fontSize: 14, color: 'var(--mut)', marginTop: 6 }}>Look it up, check it out, or check it in</div></div>
        </button>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, flex: 'none' }}>
          {[['out', 'Check out', 'ph ph-arrow-up-right', { background: 'var(--act)', color: 'var(--aci)' }], ['in', 'Check in', 'ph ph-arrow-down-left', { background: 'var(--bg)', boxShadow: '0 0 0 1px var(--hr)', color: 'var(--ink)' }]].map(([m, l, ic, st]) => (
            <button key={m} onClick={() => openScan(m)} style={{ height: 96, padding: 14, border: 0, borderRadius: 18, background: 'var(--sf)', boxShadow: '0 0 0 1px var(--hr)', color: 'var(--ink)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'flex-start', textAlign: 'left' }}>
              <span style={{ width: 36, height: 36, borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, ...st }}><i className={ic} /></span><span style={{ fontSize: 16, fontWeight: 500 }}>{l}</span></button>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8, flex: 'none' }}>
          <div style={{ padding: '12px 14px', borderRadius: 16, background: 'var(--sf)', boxShadow: '0 0 0 1px var(--hr)' }}><div style={{ fontSize: 26, fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{items.length - outs.length}</div><div style={{ fontSize: 12, color: 'var(--mut)' }}>In place</div></div>
          <div style={{ padding: '12px 14px', borderRadius: 16, background: 'var(--act)', boxShadow: '0 0 0 1px var(--ach)' }}><div style={{ fontSize: 26, fontWeight: 500, color: 'var(--aci)', fontVariantNumeric: 'tabular-nums' }}>{outs.length}</div><div style={{ fontSize: 12, color: 'var(--onac)' }}>Checked out</div></div>
          <div style={{ padding: '12px 14px', borderRadius: 16, background: 'var(--sf)', boxShadow: '0 0 0 1px var(--hr)' }}><div style={{ fontSize: 26, fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{items.filter(i => i.cond !== 'good').length}</div><div style={{ fontSize: 12, color: 'var(--mut)' }}>Need repair</div></div>
        </div>
        </div><div className={desk ? 'col' : 'contents'}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 'none' }}>
          <div className="sec-title">Out right now</div>
          <div className="card">
            {outs.slice(0, desk ? 8 : 5).map(i => (
              <button key={i.code} className="row-btn" onClick={() => openDetail(i.code)}>
                <div className="avatar">{ini(i.holder)}</div>
                <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15, fontWeight: 500 }}>{i.holder}</div><div style={{ fontSize: 13, color: 'var(--mut)', marginTop: 1 }}>{i.name}</div></div>
                <div style={{ fontSize: 12, color: 'var(--fnt)' }}>{fmt(i.lastAt)}</div>
              </button>
            ))}
            {!outs.length && <div style={{ padding: 14, fontSize: 14, color: 'var(--mut)' }}>{items.length ? 'Everything is checked in.' : admin ? 'No gear tagged yet — use New tag to add your first item.' : 'No gear tagged yet.'}</div>}
          </div>
        </div>
        {data.log.length > 0 && <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 'none' }}>
          <div className="sec-title">Recent activity</div>
          <div className="card">{data.log.slice(0, desk ? 8 : 4).map(e => <LogRow key={e.id} e={e} items={items} />)}</div>
        </div>}
        </div></div>
      </div>
    );
  }

  if (scr === 'scan') {
    body = (
      <div className={desk ? 'scan-desk' : ''} style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, padding: desk ? `28px ${PX} 24px` : '14px 16px 12px', gap: 12 }}>
        {desk && <h1 className="h" style={{ marginBottom: 4 }}>Scan</h1>}
        <Seg h={40} value={ui.mode} onPick={setMode} opts={[{ key: 'any', label: 'Look up', icon: 'ph ph-magnifying-glass' }, { key: 'out', label: 'Out', icon: 'ph ph-arrow-up-right' }, { key: 'in', label: 'In', icon: 'ph ph-arrow-down-left' }]} />
        {inBatch && (
          <div style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 10px 10px 14px', borderRadius: 'var(--radius-lg)', background: 'var(--act)', boxShadow: '0 0 0 1px var(--ac)' }}>
            <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 12, color: 'var(--onac)' }}>Checking out to</div><div style={{ fontSize: 17, fontWeight: 500 }}>{ui.batchTo}</div></div>
            <button className="btn-s" style={{ height: 36, fontSize: 13, borderRadius: 999 }} onClick={() => set({ sheet: 'person', personDraft: ui.batchTo })}>Change</button>
            <button className="btn-p" style={{ height: 36, fontSize: 13, borderRadius: 999, padding: '0 14px' }} onClick={finishBatch}>Done</button>
          </div>
        )}
        {ui.sheet === 'verify' ? <div className="camera" /> : <Scanner paused={!!ui.sheet} onScan={onCameraScan}
          hint={ui.mode === 'out' ? (ui.batchTo ? `Scan each item for ${ui.batchTo.split(' ')[0]}` : 'Pick a person first') : ui.mode === 'in' ? 'Scan to check in' : 'Point at a tag'} />}
        <form style={{ flex: 'none', display: 'flex', gap: 8 }} onSubmit={e => { e.preventDefault(); doScan(ui.manual, 'manual'); }}>
          <input className="input mono" style={{ height: 48, flex: 1 }} value={ui.manual} onChange={e => set({ manual: e.target.value })} placeholder={`Type a code to look it up, e.g. ${(data.codePrefix || 'ATSC')}-003`} autoCapitalize="characters" autoCorrect="off" />
          <button className="btn-p" type="submit" title="Look up" style={{ height: 48, width: 48, padding: 0, borderRadius: 999 }}><i className="ph ph-arrow-right" /></button>
        </form>
        {desk && (
          <div className="card" style={{ padding: 14, gap: 6, flexDirection: 'row', alignItems: 'flex-start' }}>
            <i className="ph ph-keyboard" style={{ fontSize: 18, color: 'var(--aci)', marginTop: 1 }} />
            <div style={{ fontSize: 13, color: 'var(--mut)', lineHeight: 1.45 }}>Have a USB barcode scanner? Plug it in and scan on any screen. No need to click into a box first. You can also use this computer's webcam.</div>
          </div>
        )}
        {inBatch && ui.batch.length > 0 && (
          <div className="card" style={{ maxHeight: desk ? 'none' : 150, overflow: 'auto' }}>
            <div style={{ padding: '10px 14px 8px', fontSize: 12, fontWeight: 500, color: 'var(--mut)' }}>This batch · {ui.batch.length}</div>
            {ui.batch.map(b => (
              <div key={b.logId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px 8px 14px', borderTop: '1px solid var(--hr)' }}>
                <i className="ph-fill ph-check-circle" style={{ color: 'var(--ac)', fontSize: 18 }} />
                <div style={{ flex: 1, fontSize: 15, fontWeight: 500 }}>{b.name}</div>
                <span className="mono" style={{ fontSize: 11, color: 'var(--fnt)' }}>{b.code}</span>
                <button className="btn-s" style={{ height: 30, fontSize: 12, padding: '0 10px', borderRadius: 999 }} onClick={() => undoBatch(b)}><i className="ph ph-arrow-counter-clockwise" />Undo</button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (scr === 'inventory') {
    const iq = ui.invQuery.trim().toLowerCase();
    const match = (i) => !iq || [i.name, i.code, i.loc, i.holder, i.cat].some(x => x && x.toLowerCase().includes(iq));
    let pool = items.filter(match);
    if (ui.invFilter === 'flag') pool = pool.filter(i => i.cond !== 'good');
    const groups = [];
    if (ui.invFilter !== 'in') {
      const o = pool.filter(i => i.status === 'out').sort(byName);
      if (o.length) groups.push({ title: 'Checked out', icon: 'ph ph-user', iconColor: 'var(--ac)', rows: o });
    }
    if (ui.invFilter !== 'out') {
      const locs = [...data.locs, ...new Set(pool.filter(i => i.status === 'in' && !data.locs.includes(i.loc)).map(i => i.loc))];
      locs.forEach(l => { const r = pool.filter(i => i.status === 'in' && i.loc === l).sort(byName); if (r.length) groups.push({ title: l, icon: 'ph ph-map-pin', iconColor: 'var(--ink)', rows: r }); });
    }
    body = (
      <div className="scroll" style={{ display: 'flex', flexDirection: 'column' }}>
        <div className="sticky-h" style={{ paddingLeft: PX, paddingRight: PX, paddingTop: desk ? 28 : 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}><h1 className="h">Inventory</h1>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><span style={{ fontSize: 13, color: 'var(--mut)' }}>{items.length} tags</span>
              {admin && desk && <button className="btn-s" style={{ height: 38, fontSize: 13, borderRadius: 999 }} title={`Print ${ui.labelSize.replace('x', '×')} mm labels for every item in the list below`} onClick={() => doPrint(groups.flatMap(g => g.rows))}><i className="ph ph-printer" />Print labels · {groups.reduce((a, g) => a + g.rows.length, 0)}</button>}</div></div>
          <div style={{ position: 'relative' }}><i className="ph ph-magnifying-glass" style={{ position: 'absolute', left: 16, top: 15, color: 'var(--fnt)', fontSize: 17 }} />
            <input className="input" type="search" style={{ height: 48, paddingLeft: 42, borderRadius: 999 }} value={ui.invQuery} onChange={e => set({ invQuery: e.target.value })} placeholder="Search items, people, places" /></div>
          <Seg value={ui.invFilter} onPick={k => set({ invFilter: k })} opts={[{ key: 'all', label: 'All' }, { key: 'in', label: 'In' }, { key: 'out', label: 'Out' }, { key: 'flag', label: 'Repair' }]} />
        </div>
        <div style={{ padding: `4px ${PX} 20px`, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {groups.map(g => (
            <div key={g.title} style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 'none' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 4px' }}><i className={g.icon} style={{ color: g.iconColor, fontSize: 15 }} /><span style={{ fontSize: 14, fontWeight: 500 }}>{g.title}</span><span style={{ fontSize: 12, color: 'var(--fnt)' }}>{g.rows.length}</span></div>
              <div className="card">{g.rows.map(i => (
                <button key={i.code} className={`row-btn${desk && ui.detail === i.code ? ' sel' : ''}`} onClick={() => openDetail(i.code)}>
                  <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15, fontWeight: 500 }}>{i.name}</div><div className="mono" style={{ fontSize: 11, color: 'var(--fnt)', marginTop: 3 }}>{i.code} · {i.cat}</div></div>
                  <div style={{ fontSize: 13, color: 'var(--aci)', maxWidth: '46%' }}>{i.status === 'out' ? i.holder : (i.cond !== 'good' ? COND[i.cond] : '')}</div>
                  <i className="ph ph-caret-right" style={{ color: 'var(--fnt)' }} />
                </button>
              ))}</div>
            </div>
          ))}
          {!groups.length && <div style={{ padding: '24px 4px', color: 'var(--mut)', fontSize: 14 }}>{items.length ? 'No matches.' : 'Nothing tagged yet.'}</div>}
        </div>
      </div>
    );
  }

  const labelCard = (it, note) => (
    <>
      <Seg small h={32} value={ui.labelSize} onPick={k => set({ labelSize: k })} opts={Object.keys(SIZES).map(k => ({ key: k, label: k.replace('x', '×') + ' mm' }))} />
      <LabelPreview name={it.name} code={it.code} size={ui.labelSize} />
      <div style={{ display: 'grid', gridTemplateColumns: desk ? '1fr 1fr 1fr' : '1fr 1fr', gap: 8 }}>
        {desk && <button className="btn-p" style={{ height: 46, fontSize: 14 }} onClick={() => doPrint([it])}><i className="ph ph-printer" />Print</button>}
        <button className={desk ? 'btn-s' : 'btn-p'} style={{ height: 46, fontSize: 14 }} onClick={() => doSaveLabel(it)}><i className="ph ph-download-simple" />{desk ? 'Download' : 'Save image'}</button>
        <button className="btn-s" style={{ height: 46, fontSize: 14 }} onClick={() => copyCode(it.code)}><i className="ph ph-copy" />{desk ? 'Copy' : 'Copy code'}</button>
      </div>
      <div style={{ fontSize: 12, color: 'var(--mut)', lineHeight: 1.5, padding: '0 4px' }}>{desk ? 'Print sends the label to a printer installed on this computer. Pick the Nelko PM220 and set the paper to the label size. Or download the PNG (203 dpi) and open it in the Nelko app.' : note}</div>
    </>
  );

  const di = (scr === 'detail' || desk) && ui.detail ? items.find(i => i.code === ui.detail) : null;
  let detailPanel = null;
  if (di) {
    const notesVal = ui.notesDraft ?? di.notes;
    const view = (
      <div className="scroll" style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: desk ? '16px 20px 24px' : '10px 16px 20px' }}>
        {desk
          ? <button className="icon-btn" title="Close" style={{ alignSelf: 'flex-end', width: 36, height: 36 }} onClick={closeDetail}><i className="ph ph-x" /></button>
          : <button onClick={() => set({ screen: ui.prev || 'home' })} style={{ alignSelf: 'flex-start', height: 36, padding: '0 14px 0 8px', border: '1px solid var(--hr)', borderRadius: 999, background: 'transparent', color: 'var(--ink)', fontSize: 14, display: 'flex', alignItems: 'center', gap: 4 }}><i className="ph ph-caret-left" style={{ fontSize: 16 }} />{{ home: 'Home', inventory: 'Items', admin: 'Admin', scan: 'Scan', new: 'New tag' }[ui.prev] || 'Back'}</button>}
        <div style={{ padding: '0 4px', flex: 'none', display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0 }}><div className="mono" style={{ fontSize: 12, color: 'var(--mut)' }}>{di.code} · {di.cat}</div><div style={{ fontSize: 28, fontWeight: 500, letterSpacing: '-.02em', marginTop: 4, lineHeight: 1.1 }}>{di.name}</div></div>
          {admin && <button className="btn-s" style={{ height: 36, fontSize: 13, borderRadius: 999, padding: '0 12px', flex: 'none' }} onClick={() => set({ sheet: 'editItem', itemEdit: { code: di.code, name: di.name, cat: di.cat, home: di.home || di.loc || '', newCode: di.code, confirm: false, err: '' } })}><i className="ph ph-pencil-simple" />Edit</button>}
        </div>
        <StatusCard item={di} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button className="btn-p" style={{ height: 50, fontSize: 15 }} onClick={() => openItemSheet(di.code, di.status === 'in' ? 'out' : 'in')}><i className={di.status === 'in' ? 'ph ph-arrow-up-right' : 'ph ph-arrow-down-left'} />{di.status === 'in' ? 'Check out' : 'Check in'}</button>
          <button className="btn-s" onClick={() => openItemSheet(di.code, 'in')}><i className="ph ph-arrows-left-right" />{di.status === 'in' ? 'Move' : 'Elsewhere'}</button>
        </div>
        <div className="card">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
            <div style={{ padding: '12px 14px', borderRight: '1px solid var(--hr)' }}><div className="lbl">Condition</div><div style={{ fontSize: 15, fontWeight: 500, marginTop: 2, color: di.cond !== 'good' ? 'var(--aci)' : 'var(--ink)' }}>{COND[di.cond || 'good']}</div></div>
            <div style={{ padding: '12px 14px' }}><div className="lbl">Home</div><div style={{ fontSize: 15, fontWeight: 500, marginTop: 2 }}>{di.home || di.loc}</div></div>
          </div>
          <div style={{ borderTop: '1px solid var(--hr)', padding: '12px 14px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: 30 }}><span className="lbl">Notes</span>
              {admin && di.cond !== 'good' && <button className="btn-s" style={{ height: 30, fontSize: 12, padding: '0 10px', borderRadius: 999 }} onClick={async () => { if (await run(`/items/${encodeURIComponent(di.code)}`, { method: 'PATCH', body: { cond: 'good' } })) toast(`${di.name} marked repaired`); }}><i className="ph ph-check" />Mark repaired</button>}</div>
            <textarea className="input" rows={2} value={notesVal} placeholder="Anything the next person should know"
              onChange={e => set({ notesDraft: e.target.value })}
              onBlur={() => { if (ui.notesDraft != null && ui.notesDraft !== di.notes) run(`/items/${encodeURIComponent(di.code)}`, { method: 'PATCH', body: { notes: ui.notesDraft } }).then(() => set({ notesDraft: null })); }} />
          </div>
        </div>
        {admin && (
          <div className="card" style={{ padding: 14, gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}><span style={{ fontSize: 14, fontWeight: 500 }}>Label · Nelko PM220</span><span style={{ fontSize: 12, color: 'var(--fnt)' }}>Code 39</span></div>
            {labelCard(di, 'Save image opens your share sheet — pick the Nelko app to print, or save it to Photos and import it there. You can also add a Code 39 barcode in the Nelko app and paste the code.')}
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 'none' }}>
          <div className="sec-title">History</div>
          <div className="card">{data.log.filter(e => e.code === di.code).map(e => <LogRow key={e.id} e={e} items={items} short />)}</div>
        </div>
      </div>
    );
    if (desk) detailPanel = <aside className="detail-panel" key={di.code}>{view}</aside>;
    else body = view;
  } else if (scr === 'detail' && !desk) {
    body = <div className="scroll" style={{ padding: 16 }}><button className="btn-s" onClick={() => go('home')}>Item not found — go home</button></div>;
  }

  if (scr === 'new' && admin) {
    const ci = ui.created ? items.find(i => i.code === ui.created) : null;
    const previewCode = ui.newMode === 'gen' ? nextCode() : ui.newCode.trim().toUpperCase();
    body = (
      <div className="scroll" style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: `${desk ? 28 : 14}px ${PX} 20px` }}>
        {!ci ? (<>
          <h1 className="h">New tag</h1>
          <div className={desk ? 'new-grid' : 'contents'}><div className={desk ? 'col' : 'contents'}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span className="lbl">Item name</span>
            <input className="input" value={ui.newName} onChange={e => set({ newName: e.target.value })} placeholder="e.g. Mic 6" /></label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}><span className="lbl">Category</span>
            <div className="chips">{CATS.map(c => <Chip key={c} on={c === ui.newCat} onClick={() => set({ newCat: c })}>{c}</Chip>)}</div></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}><span className="lbl">Where it lives</span>
            <div className="chips">{data.locs.map(c => <Chip key={c} on={c === newLoc} onClick={() => set({ newLoc: c })}>{c}</Chip>)}</div></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}><span className="lbl">Barcode</span>
            <Seg h={36} value={ui.newMode} onPick={k => set({ newMode: k, newErr: '' })} opts={[{ key: 'gen', label: 'Generate new' }, { key: 'existing', label: 'Use existing' }]} />
            {ui.newMode === 'existing' && (
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="input mono" style={{ height: 46, flex: 1 }} value={ui.newCode} onChange={e => set({ newCode: e.target.value })} placeholder="Scan or type the code on the tag" autoCapitalize="characters" autoCorrect="off" />
                <button className="btn-s" title="Scan with camera" style={{ height: 46, width: 46, padding: 0, borderRadius: 999, fontSize: 18 }} onClick={() => set({ sheet: 'scancode' })}><i className="ph ph-camera" /></button>
              </div>
            )}
          </div>
          </div><div className={desk ? 'col' : 'contents'}>
          {desk && <span className="lbl">Label preview</span>}
          {desk && <Seg small h={32} value={ui.labelSize} onPick={k => set({ labelSize: k })} opts={Object.keys(SIZES).map(k => ({ key: k, label: k.replace('x', '×') + ' mm' }))} />}
          <LabelPreview name={ui.newName.trim() || 'Item name'} code={previewCode || '—'} size={ui.labelSize} />
          {ui.newErr && <div className="err"><i className="ph ph-warning-circle" />{ui.newErr}</div>}
          <button className="btn-p" onClick={createItem}><i className="ph ph-plus" />Create tag</button>
          </div></div>
        </>) : (<div className={desk ? 'created-desk' : 'contents'}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 4px 0' }}>
            <div style={{ width: 44, height: 44, borderRadius: 999, background: 'var(--act)', boxShadow: '0 0 0 1px var(--ac)', color: 'var(--aci)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}><i className="ph ph-check" /></div>
            <div style={{ fontSize: 24, fontWeight: 500, letterSpacing: '-.02em', marginTop: 10 }}>{ci.name} is tagged</div>
            <div style={{ fontSize: 14, color: 'var(--mut)' }}>Home: {ci.home}. Print the label and stick it on.</div>
          </div>
          {labelCard(ci, 'Sized for the Nelko PM220 (203 dpi). Save image opens your share sheet — pick the Nelko app to print.')}
          <button className="btn-s" onClick={() => set({ created: null, newName: '', newCode: '', newMode: 'gen' })}><i className="ph ph-plus" />Tag another item</button>
        </div>)}
      </div>
    );
  }

  if (scr === 'admin' && admin) {
    let arows = items.slice().sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
    if (ui.adminFilter === 'out') arows = arows.filter(i => i.status === 'out');
    if (ui.adminFilter === 'flag') arows = arows.filter(i => i.cond !== 'good');
    const lp = (ui.logPerson || ui.logQuery).trim().toLowerCase();
    const logList = lp ? data.log.filter(e => [e.to, e.by, e.from].some(x => x && x.toLowerCase().includes(lp))) : data.log;
    const freq = {};
    data.log.forEach(e => [e.to, e.by].forEach(n => n && (freq[n] = (freq[n] || 0) + 1)));
    const topPeople = Object.keys(freq).sort((a, b) => freq[b] - freq[a]).slice(0, 10);
    const holding = ui.logPerson ? items.filter(i => i.status === 'out' && i.holder === ui.logPerson).map(i => i.name) : [];
    const addCrew = async () => {
      const name = ui.newCrewName.trim().replace(/\s+/g, ' '), id = ui.newCrewId;
      if (name.split(' ').length < 2) return set({ crewErr: 'Enter their first and last name.' });
      if (id.length < 1) return set({ crewErr: 'Enter their ID number (up to 7 digits).' });
      try { setData(await api('/crew', { method: 'POST', body: { name, id, admin: ui.newCrewAdmin } })); set({ newCrewName: '', newCrewId: '', newCrewAdmin: false, crewErr: '' }); toast(`${name} added to crew`); }
      catch (e) { set({ crewErr: e.message }); }
    };
    const addActor = async () => {
      const name = ui.newActorName.trim().replace(/\s+/g, ' ');
      if (name.length < 2) return set({ actorErr: 'Enter a name.' });
      try { setData(await api('/roster', { method: 'POST', body: { name } })); set({ newActorName: '', actorErr: '' }); toast(`${name} added`); }
      catch (e) { set({ actorErr: e.message }); }
    };
    const cq = ui.crewQuery.trim().toLowerCase();
    const crewList = (data.users || []).filter(u => !cq || u.name.toLowerCase().includes(cq) || u.id.includes(cq));
    const crewNames = new Set((data.users || []).map(u => u.name.toLowerCase()));
    const aq = ui.actorQuery.trim().toLowerCase();
    const actorList = (data.roster || []).filter(n => !crewNames.has(n.toLowerCase())).filter(n => !aq || n.toLowerCase().includes(aq)).sort((a, b) => a.localeCompare(b));
    const holdingOf = (n) => items.filter(i => i.status === 'out' && i.holder === n).length;
    body = (
      <div className="scroll" style={{ display: 'flex', flexDirection: 'column' }}>
        <div className="sticky-h" style={{ paddingLeft: PX, paddingRight: PX, paddingTop: desk ? 28 : 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}><h1 className="h">Admin</h1><i className="ph ph-shield-check" style={{ fontSize: 22, color: 'var(--aci)' }} /></div>
          <Seg value={ui.adminTab} onPick={k => set({ adminTab: k })} opts={[{ key: 'items', label: 'Last out' }, { key: 'log', label: 'Log' }, { key: 'crew', label: 'Crew' }, { key: 'actors', label: 'Actors' }]} />
        </div>
        <div style={{ padding: `4px ${PX} 20px`, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {ui.adminTab === 'items' && (<>
            <div className="chips scrollx">{[['all', 'All items'], ['out', `Out now · ${outs.length}`], ['flag', 'Needs repair']].map(([k, l]) => <Chip sm key={k} on={ui.adminFilter === k} onClick={() => set({ adminFilter: k })}>{l}</Chip>)}</div>
            <div className="card">
              {arows.map(i => {
                const out = i.status === 'out', flag = i.cond !== 'good';
                return (
                  <button key={i.code} className="row-btn" style={{ alignItems: 'flex-start' }} onClick={() => openDetail(i.code)}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}><span style={{ fontSize: 15, fontWeight: 500 }}>{i.name}</span><span className="mono" style={{ fontSize: 11, color: 'var(--fnt)' }}>{i.code}</span></div>
                      <div style={{ fontSize: 14, marginTop: 4 }}>{i.lastTo ? `Last checked out to ${i.lastTo}` : 'Never checked out'}</div>
                      <div style={{ fontSize: 12, color: 'var(--fnt)', marginTop: 2 }}>{i.lastTo ? `by ${i.lastBy} · ${fmt(i.lastAt)}` : `Home: ${i.home || i.loc}`}</div>
                    </div>
                    <span style={{ flex: 'none', fontSize: 11, fontWeight: 500, padding: '3px 9px', borderRadius: 999, background: out ? 'var(--act)' : 'transparent', color: out ? 'var(--onac)' : flag ? 'var(--aci)' : 'var(--ink)', boxShadow: `0 0 0 1px ${out ? 'var(--ac)' : flag ? 'var(--ach)' : 'var(--hr)'}` }}>{out ? 'OUT' : flag ? 'REPAIR' : 'IN'}</span>
                  </button>
                );
              })}
              {!arows.length && <div style={{ padding: 14, color: 'var(--mut)', fontSize: 14 }}>Nothing here.</div>}
            </div>
          </>)}
          {ui.adminTab === 'log' && (<>
            <div style={{ position: 'relative' }}><i className="ph ph-user" style={{ position: 'absolute', left: 16, top: 15, color: 'var(--fnt)', fontSize: 17 }} />
              <input className="input" style={{ height: 48, paddingLeft: 42, paddingRight: 44, borderRadius: 999 }} value={ui.logQuery} onChange={e => set({ logQuery: e.target.value, logPerson: '' })} placeholder="Filter by person" />
              {lp && <button title="Clear" onClick={() => set({ logQuery: '', logPerson: '' })} style={{ position: 'absolute', right: 6, top: 6, width: 36, height: 36, border: 0, borderRadius: 999, background: 'transparent', color: 'var(--mut)', fontSize: 16 }}><i className="ph ph-x" /></button>}
            </div>
            <div className="chips scrollx">{topPeople.map(n => <Chip sm key={n} on={n === ui.logPerson} onClick={() => set({ logPerson: ui.logPerson === n ? '' : n, logQuery: '' })}>{n}</Chip>)}</div>
            {ui.logPerson && <div style={{ padding: '12px 14px', borderRadius: 'var(--radius-lg)', background: 'var(--act)', boxShadow: '0 0 0 1px var(--ac)' }}><div style={{ fontSize: 12, color: 'var(--onac)' }}>{ui.logPerson} has right now</div><div style={{ fontSize: 15, fontWeight: 500, marginTop: 2 }}>{holding.length ? holding.join(', ') : 'Nothing checked out'}</div></div>}
            <div className="card">
              {logList.map(e => <LogRow key={e.id} e={e} items={items} />)}
              {!logList.length && <div style={{ padding: 14, color: 'var(--mut)', fontSize: 14 }}>{lp ? 'No activity for that name.' : 'No activity yet.'}</div>}
            </div>
          </>)}
          {ui.adminTab === 'crew' && (<>
            <div style={{ fontSize: 13, color: 'var(--mut)', lineHeight: 1.45, padding: '0 4px' }}>Crew sign in with their name and ID. Admins can create tags, print labels and see this panel. Everyone can check gear in and out.</div>
            <button className="card" onClick={() => run('/settings', { method: 'POST', body: { crewLock: !data.settings?.crewLock } })} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: '12px 14px', border: 0, color: 'var(--ink)', textAlign: 'left' }}>
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15, fontWeight: 500 }}>Only listed crew can sign in</div><div style={{ fontSize: 12, color: 'var(--fnt)', marginTop: 2 }}>{data.settings?.crewLock ? 'On: IDs must be on this list, and the name has to match.' : 'Off: anyone with a name and ID can sign in and is added here.'}</div></div>
              <span className={`switch${data.settings?.crewLock ? ' on' : ''}`}><span /></span>
            </button>
            {(data.users || []).length > 6 && <div style={{ position: 'relative' }}><i className="ph ph-magnifying-glass" style={{ position: 'absolute', left: 16, top: 15, color: 'var(--fnt)', fontSize: 17 }} />
              <input className="input" type="search" style={{ height: 48, paddingLeft: 42, borderRadius: 999 }} value={ui.crewQuery} onChange={e => set({ crewQuery: e.target.value })} placeholder="Search crew by name or ID" /></div>}
            <div className="card">
              {crewList.map(u => {
                const on = (data.adminIds || []).includes(u.id), owner = (data.ownerIds || []).includes(u.id);
                return (
                  <div key={u.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 8px 10px 14px', borderTop: '1px solid var(--hr)', marginTop: -1 }}>
                    <div className="avatar">{ini(u.name)}</div>
                    <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.name}{u.id === me.id ? ' (you)' : ''}</div><div style={{ fontSize: 12, color: 'var(--fnt)', marginTop: 2 }}><span className="mono">{u.id}</span> · {u.seen ? 'Last in ' + fmt(u.seen) : 'Never signed in'}</div></div>
                    <button onClick={() => owner ? toast(`${u.id} is a permanent admin`) : run(`/admins/${u.id}/toggle`, { method: 'POST' })} style={{ height: 32, padding: '0 12px', border: `1px solid ${on ? 'var(--ac)' : 'var(--hr)'}`, borderRadius: 999, background: on ? 'var(--act)' : 'transparent', color: on ? 'var(--onac)' : 'var(--ink)', fontSize: 12, fontWeight: 500, flex: 'none' }}>{on ? 'Admin' : 'Make admin'}</button>
                    <button className="icon-btn" title={`Edit ${u.name}`} style={{ width: 34, height: 34, fontSize: 15, border: 0 }} onClick={() => set({ sheet: 'editPerson', edit: { kind: 'crew', key: u.id, name: u.name === 'Not signed in yet' ? '' : u.name, id: u.id, owner, self: u.id === me.id, confirm: false, err: '' } })}><i className="ph ph-pencil-simple" /></button>
                  </div>
                );
              })}
              {!crewList.length && <div style={{ padding: 14, color: 'var(--mut)', fontSize: 14 }}>{cq ? 'No crew match that.' : 'No crew yet.'}</div>}
            </div>
            <form className="card" style={{ padding: 14, gap: 10 }} onSubmit={e => { e.preventDefault(); addCrew(); }}>
              <div style={{ fontSize: 14, fontWeight: 500 }}>Add a crew member</div>
              <div style={{ display: 'grid', gridTemplateColumns: desk ? '1fr 180px' : '1fr', gap: 8 }}>
                <input className="input" style={{ height: 46 }} value={ui.newCrewName} onChange={e => set({ newCrewName: e.target.value, crewErr: '' })} placeholder="First and last name" autoComplete="off" />
                <input className="input mono" style={{ height: 46, letterSpacing: '.18em' }} value={ui.newCrewId} onChange={e => set({ newCrewId: e.target.value.replace(/\D/g, '').slice(0, 7), crewErr: '' })} placeholder="ID number" inputMode="numeric" />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
                <Chip sm on={ui.newCrewAdmin} onClick={(e) => { e.preventDefault(); set({ newCrewAdmin: !ui.newCrewAdmin }); }}><i className={ui.newCrewAdmin ? 'ph-fill ph-shield-check' : 'ph ph-shield'} />Admin</Chip>
                <button className="btn-p" type="submit" style={{ height: 44, fontSize: 14 }}><i className="ph ph-user-plus" />Add to crew</button>
              </div>
              {ui.crewErr && <div className="err"><i className="ph ph-warning-circle" />{ui.crewErr}</div>}
            </form>
          </>)}
          {ui.adminTab === 'actors' && (<>
            <div style={{ fontSize: 13, color: 'var(--mut)', lineHeight: 1.45, padding: '0 4px' }}>Actors and anyone else who borrows gear. They show up as name suggestions at check-out. New names are added automatically when gear is checked out to them.</div>
            <div style={{ position: 'relative' }}><i className="ph ph-magnifying-glass" style={{ position: 'absolute', left: 16, top: 15, color: 'var(--fnt)', fontSize: 17 }} />
              <input className="input" type="search" style={{ height: 48, paddingLeft: 42, borderRadius: 999 }} value={ui.actorQuery} onChange={e => set({ actorQuery: e.target.value })} placeholder="Search actors" /></div>
            <div className="card">
              {actorList.map(n => {
                const h = holdingOf(n);
                return (
                  <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 8px 10px 14px', borderTop: '1px solid var(--hr)', marginTop: -1 }}>
                    <div className="avatar">{ini(n)}</div>
                    <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15, fontWeight: 500 }}>{n}</div><div style={{ fontSize: 12, color: h ? 'var(--aci)' : 'var(--fnt)', marginTop: 2 }}>{h ? `Has ${h} item${h > 1 ? 's' : ''} out` : 'Nothing out'}</div></div>
                    <button className="icon-btn" title={`Edit ${n}`} style={{ width: 34, height: 34, fontSize: 15, border: 0 }} onClick={() => set({ sheet: 'editPerson', edit: { kind: 'actor', key: n, name: n, confirm: false, err: '' } })}><i className="ph ph-pencil-simple" /></button>
                  </div>
                );
              })}
              {!actorList.length && <div style={{ padding: 14, color: 'var(--mut)', fontSize: 14 }}>{aq ? 'No one matches that.' : 'No actors yet. Add them below.'}</div>}
            </div>
            <form style={{ display: 'flex', gap: 8 }} onSubmit={e => { e.preventDefault(); addActor(); }}>
              <input className="input" style={{ height: 48, flex: 1 }} value={ui.newActorName} onChange={e => set({ newActorName: e.target.value, actorErr: '' })} placeholder="Add an actor’s name" autoComplete="off" />
              <button className="btn-p" type="submit" style={{ height: 48, fontSize: 14 }}>Add</button>
            </form>
            {ui.actorErr && <div className="err"><i className="ph ph-warning-circle" />{ui.actorErr}</div>}
          </>)}
        </div>
      </div>
    );
  }
  if (scr === 'places' && admin) {
    const pq = ui.placeQuery.trim().toLowerCase();
    const extra = [...new Set(items.flatMap(i => [i.status === 'in' ? i.loc : null, i.home]).filter(l => l && !data.locs.includes(l)))];
    const placeList = [...data.locs, ...extra].filter(l => !pq || l.toLowerCase().includes(pq));
    const addLoc = async () => {
      const n = ui.newLocName.trim().replace(/\s+/g, ' ');
      if (!n) return set({ locErr: 'Enter a name for the place.' });
      try { setData(await api('/locations', { method: 'POST', body: { name: n } })); set({ newLocName: '', locErr: '' }); toast(`Added ${n}`); }
      catch (e) { set({ locErr: e.message }); }
    };
    body = (
      <div className="scroll" style={{ display: 'flex', flexDirection: 'column' }}>
        <div className="sticky-h" style={{ paddingLeft: PX, paddingRight: PX, paddingTop: desk ? 28 : 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}><h1 className="h">Places</h1><span style={{ fontSize: 13, color: 'var(--mut)' }}>{data.locs.length} places</span></div>
          <div style={{ position: 'relative' }}><i className="ph ph-magnifying-glass" style={{ position: 'absolute', left: 16, top: 15, color: 'var(--fnt)', fontSize: 17 }} />
            <input className="input" type="search" style={{ height: 48, paddingLeft: 42, borderRadius: 999 }} value={ui.placeQuery} onChange={e => set({ placeQuery: e.target.value })} placeholder="Search places" /></div>
        </div>
        <div style={{ padding: `4px ${PX} 20px`, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 13, color: 'var(--mut)', lineHeight: 1.45, padding: '0 4px' }}>Where gear lives and gets checked in to. Crew pick from this list, and can type a new place, which gets added here.</div>
          <div className={desk ? 'place-grid' : 'card'}>
            {placeList.map(l => {
              const here = items.filter(i => i.status === 'in' && i.loc === l).length, home = items.filter(i => i.home === l).length;
              const open = () => set({ sheet: 'editPlace', placeEdit: { key: l, name: l, moveTo: '', confirm: false, err: '' } });
              return (
                <button key={l} className={desk ? 'place-card' : 'row-btn'} onClick={open}>
                  <span style={{ width: 36, height: 36, flex: 'none', borderRadius: 999, background: here ? 'var(--act)' : 'var(--bg)', boxShadow: '0 0 0 1px var(--hr)', color: here ? 'var(--aci)' : 'var(--fnt)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 17 }}><i className={here ? 'ph-fill ph-map-pin' : 'ph ph-map-pin'} /></span>
                  <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15, fontWeight: 500 }}>{l}{!data.locs.includes(l) ? ' · not on list' : ''}</div><div style={{ fontSize: 12, color: 'var(--fnt)', marginTop: 2 }}>{here === 1 ? '1 item here' : `${here} items here`}{home ? ` · home for ${home}` : ''}</div></div>
                  <i className="ph ph-pencil-simple" style={{ color: 'var(--fnt)' }} />
                </button>
              );
            })}
            {!placeList.length && <div style={{ padding: 14, color: 'var(--mut)', fontSize: 14 }}>{pq ? 'No places match that.' : 'No places yet.'}</div>}
          </div>
          <form className="card" style={{ padding: 14, gap: 10 }} onSubmit={e => { e.preventDefault(); addLoc(); }}>
            <div style={{ fontSize: 14, fontWeight: 500 }}>Add a place</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input" style={{ height: 46, flex: 1 }} value={ui.newLocName} onChange={e => set({ newLocName: e.target.value, locErr: '' })} placeholder="e.g. Stage right wing" />
              <button className="btn-p" type="submit" style={{ height: 46, fontSize: 14 }}><i className="ph ph-plus" />Add</button>
            </div>
            {ui.locErr && <div className="err"><i className="ph ph-warning-circle" />{ui.locErr}</div>}
          </form>
        </div>
      </div>
    );
  }
  if (!body) body = <div className="scroll" />;

  // ---------------- tab bar
  const T = (key, icon, label) => ({ key, icon, label });
  const tabDefs = admin
    ? [T('home', 'house', 'Home'), T('inventory', 'package', 'Items'), T('scan', 'barcode', 'Scan'), T('new', 'tag', 'New tag'), T('places', 'map-pin', 'Places'), T('admin', 'shield-check', 'Admin')]
    : [T('home', 'house', 'Home'), T('scan', 'barcode', 'Scan'), T('inventory', 'package', 'Items')];

  // ---------------- sheet
  const si = ui.scanned ? items.find(i => i.code === ui.scanned) : null;
  let sheet = null;
  if (ui.sheet === 'person') {
    const pq = ui.personDraft.trim().toLowerCase();
    sheet = (<>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div><div style={{ fontSize: 12, color: 'var(--aci)' }}>Batch check-out</div><div style={{ fontSize: 22, fontWeight: 500, marginTop: 2 }}>Who’s getting gear?</div></div>
        <button className="icon-btn" title="Close" style={{ width: 36, height: 36 }} onClick={() => set({ sheet: null, pendingCode: null })}><i className="ph ph-x" /></button>
      </div>
      <form onSubmit={e => { e.preventDefault(); startBatch(); }}><input className="input" style={{ borderColor: 'var(--color-neutral-700)' }} autoFocus value={ui.personDraft} onChange={e => set({ personDraft: e.target.value })} placeholder="Actor or crew member’s name" autoComplete="off" /></form>
      <div className="chips">{people.filter(n => !pq || n.toLowerCase().includes(pq)).slice(0, 10).map(n => <Chip key={n} on={n === ui.personDraft} onClick={() => set({ personDraft: n })}>{n}</Chip>)}</div>
      {pq.length > 1 && !people.some(p => p.toLowerCase() === pq) && <div style={{ fontSize: 12, color: 'var(--mut)' }}>New name — they’ll be added to the roster.</div>}
      <button className="btn-p" disabled={pq.length < 2} onClick={startBatch}><i className="ph ph-barcode" />Start scanning</button>
    </>);
  } else if (ui.sheet === 'verify' && ui.verify) {
    const v = ui.verify, vi = items.find(i => i.code === v.code);
    const what = v.type === 'in' ? `${v.move ? 'Move' : 'Check in'} to ${v.loc}` : `${v.reassigned ? 'Reassign' : 'Check out'} to ${v.to}`;
    const back = () => v.type === 'batch' ? set({ sheet: null, verify: null }) : set({ sheet: 'item', verify: null });
    sheet = (<>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div style={{ minWidth: 0 }}><div style={{ fontSize: 12, color: 'var(--aci)' }}>Step 2 · Scan to confirm</div><div style={{ fontSize: 22, fontWeight: 500, marginTop: 2 }}>{vi ? vi.name : v.code}</div><div style={{ fontSize: 14, color: 'var(--mut)', marginTop: 2 }}>{what}</div></div>
        <button className="icon-btn" title="Back" style={{ width: 36, height: 36 }} onClick={back}><i className="ph ph-x" /></button>
      </div>
      <div style={{ height: desk ? 300 : 260, display: 'flex' }}><Scanner paused={false} onScan={onCameraScan} hint={`Scan the ${v.code} tag`} /></div>
      {desk && <div style={{ fontSize: 12, color: 'var(--mut)', textAlign: 'center' }}>Or scan it with a USB barcode scanner.</div>}
      {v.err && <div className="err"><i className="ph ph-warning-circle" />{v.err}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: admin ? '1fr 1fr' : '1fr', gap: 8 }}>
        {admin && <button className="btn-s" style={{ color: 'var(--aci)', borderColor: 'var(--ach)' }} onClick={() => runPending(v, 'override')}><i className="ph ph-shield-check" />Admin override</button>}
        <button className="btn-s" onClick={back}>{v.type === 'batch' ? 'Skip' : 'Back'}</button>
      </div>
      {admin && <div style={{ fontSize: 12, color: 'var(--fnt)', lineHeight: 1.45 }}>Override skips the scan. It’s marked as an admin override in the log.</div>}
    </>);
  } else if (ui.sheet === 'editPlace' && ui.placeEdit) {
    const pe = ui.placeEdit;
    const setPe = (p) => set(s => ({ placeEdit: { ...s.placeEdit, ...p } }));
    const hereItems = items.filter(i => i.status === 'in' && i.loc === pe.key).sort(byName);
    const homeOnly = items.filter(i => i.home === pe.key && !(i.status === 'in' && i.loc === pe.key)).sort(byName);
    const affected = hereItems.length + homeOnly.length;
    const others = data.locs.filter(l => l !== pe.key);
    const savePlace = async () => {
      const to = pe.name.trim().replace(/\s+/g, ' ');
      if (!to) return setPe({ err: 'Enter a name for the place.' });
      if (to === pe.key) return set({ sheet: null, placeEdit: null });
      try { setData(await api('/locations', { method: 'PATCH', body: { from: pe.key, to } })); set(s => ({ sheet: null, placeEdit: null, lastInLoc: s.lastInLoc === pe.key ? to : s.lastInLoc, newLoc: s.newLoc === pe.key ? to : s.newLoc })); toast(`Renamed to ${to}`); }
      catch (e) { setPe({ err: e.message }); }
    };
    const delPlace = async () => {
      if (affected && !pe.moveTo) return setPe({ err: 'Pick where its items should go.' });
      try { setData(await api(`/locations/${encodeURIComponent(pe.key)}${pe.moveTo ? `?moveTo=${encodeURIComponent(pe.moveTo)}` : ''}`, { method: 'DELETE' })); set(s => ({ sheet: null, placeEdit: null, lastInLoc: s.lastInLoc === pe.key ? '' : s.lastInLoc, newLoc: s.newLoc === pe.key ? '' : s.newLoc })); toast(`Deleted ${pe.key}${affected ? ` · items moved to ${pe.moveTo}` : ''}`); }
      catch (e) { setPe({ err: e.message }); }
    };
    sheet = (<>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div><div style={{ fontSize: 12, color: 'var(--aci)' }}>Place</div><div style={{ fontSize: 22, fontWeight: 500, marginTop: 2 }}>{pe.key}</div></div>
        <button className="icon-btn" title="Close" style={{ width: 36, height: 36 }} onClick={() => set({ sheet: null, placeEdit: null })}><i className="ph ph-x" /></button>
      </div>
      <form style={{ display: 'flex', flexDirection: 'column', gap: 10 }} onSubmit={e => { e.preventDefault(); savePlace(); }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span className="lbl">Name</span>
          <input className="input" value={pe.name} onChange={e => setPe({ name: e.target.value, err: '' })} placeholder="Place name" autoComplete="off" /></label>
        <div style={{ fontSize: 12, color: 'var(--mut)', lineHeight: 1.45 }}>Renaming updates every item here, every item whose home it is, and the history log.</div>
        <button className="btn-p" type="submit"><i className="ph ph-check" />Save name</button>
      </form>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="lbl" style={{ padding: '0 4px' }}>Here now · {hereItems.length}</span>
        <div className="card" style={{ maxHeight: 220, overflow: 'auto' }}>
          {hereItems.map(i => (
            <button key={i.code} className="row-btn" style={{ padding: '10px 14px' }} onClick={() => openDetail(i.code)}>
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 14, fontWeight: 500 }}>{i.name}</div><div className="mono" style={{ fontSize: 11, color: 'var(--fnt)', marginTop: 2 }}>{i.code} · {i.cat}</div></div>
              <i className="ph ph-caret-right" style={{ color: 'var(--fnt)' }} />
            </button>
          ))}
          {!hereItems.length && <div style={{ padding: '10px 14px', fontSize: 13, color: 'var(--mut)' }}>Nothing here right now.</div>}
        </div>
        {homeOnly.length > 0 && <div style={{ fontSize: 12, color: 'var(--fnt)', padding: '0 4px' }}>Also home for {homeOnly.length} item{homeOnly.length > 1 ? 's' : ''} that {homeOnly.length > 1 ? 'are' : 'is'} somewhere else right now.</div>}
      </div>
      {pe.confirm ? (
        <div style={{ padding: 14, borderRadius: 'var(--radius-lg)', background: 'var(--bg)', boxShadow: '0 0 0 1px var(--aci)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 14, lineHeight: 1.45 }}>Delete <b style={{ fontWeight: 600 }}>{pe.key}</b>?{affected ? ` Move its ${affected} item${affected > 1 ? 's' : ''} to:` : ' Nothing is stored here.'}</div>
          {affected > 0 && <div className="chips">{others.map(l => <Chip key={l} sm on={pe.moveTo === l} onClick={() => setPe({ moveTo: l, err: '' })}><i className="ph ph-map-pin" />{l}</Chip>)}</div>}
          {affected > 0 && !others.length && <div style={{ fontSize: 13, color: 'var(--aci)' }}>Add another place first so these items have somewhere to go.</div>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button className="btn-p" style={{ height: 46, fontSize: 14 }} disabled={affected > 0 && !pe.moveTo} onClick={delPlace}><i className="ph ph-trash" />Delete place</button>
            <button className="btn-s" style={{ height: 46, fontSize: 14 }} onClick={() => setPe({ confirm: false, moveTo: '', err: '' })}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="btn-s" style={{ color: 'var(--aci)' }} onClick={() => setPe({ confirm: true, err: '' })}><i className="ph ph-trash" />Delete place</button>
      )}
      {pe.err && <div className="err"><i className="ph ph-warning-circle" />{pe.err}</div>}
    </>);
  } else if (ui.sheet === 'editItem' && ui.itemEdit) {
    const ie = ui.itemEdit, cur = items.find(i => i.code === ie.code);
    const setIe = (p) => set(s => ({ itemEdit: { ...s.itemEdit, ...p } }));
    const codeChanged = ie.newCode.trim().toUpperCase() !== ie.code;
    const saveItem = async () => {
      if (!ie.name.trim()) return setIe({ err: 'Give the item a name.' });
      try {
        const r = await api(`/items/${encodeURIComponent(ie.code)}`, { method: 'PUT', body: { name: ie.name.trim(), cat: ie.cat, home: ie.home, code: ie.newCode.trim().toUpperCase() } });
        setData(r); set(s => ({ sheet: null, itemEdit: null, detail: s.detail === ie.code ? r.code : s.detail, created: s.created === ie.code ? r.code : s.created }));
        toast(codeChanged ? `Saved. Reprint the label for ${r.code}` : `Saved ${ie.name.trim()}`);
      } catch (e) { setIe({ err: e.message }); }
    };
    const delItem = async () => {
      try {
        const r = await api(`/items/${encodeURIComponent(ie.code)}`, { method: 'DELETE' });
        setData(r);
        set(s => ({ sheet: null, itemEdit: null, detail: null, screen: s.screen === 'detail' ? (s.prev || 'inventory') : s.screen }));
        toast(`Deleted ${ie.name || ie.code}`);
      } catch (e) { setIe({ err: e.message, confirm: false }); }
    };
    sheet = (<>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div><div className="mono" style={{ fontSize: 12, color: 'var(--aci)' }}>{ie.code}</div><div style={{ fontSize: 22, fontWeight: 500, marginTop: 2 }}>Edit item</div></div>
        <button className="icon-btn" title="Close" style={{ width: 36, height: 36 }} onClick={() => set({ sheet: null, itemEdit: null })}><i className="ph ph-x" /></button>
      </div>
      <form style={{ display: 'flex', flexDirection: 'column', gap: 14 }} onSubmit={e => { e.preventDefault(); saveItem(); }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span className="lbl">Item name</span>
          <input className="input" value={ie.name} onChange={e => setIe({ name: e.target.value, err: '' })} placeholder="e.g. Mic 6" /></label>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}><span className="lbl">Category</span>
          <div className="chips">{CATS.map(c => <Chip key={c} on={c === ie.cat} onClick={(e) => { e.preventDefault(); setIe({ cat: c }); }}>{c}</Chip>)}</div></div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}><span className="lbl">Where it lives (home)</span>
          <div className="chips">{[...new Set([...data.locs, ...(ie.home ? [ie.home] : [])])].map(c => <Chip key={c} on={c === ie.home} onClick={(e) => { e.preventDefault(); setIe({ home: c }); }}>{c}</Chip>)}</div></div>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span className="lbl">Barcode</span>
          <input className="input mono" value={ie.newCode} onChange={e => setIe({ newCode: e.target.value, err: '' })} autoCapitalize="characters" autoCorrect="off" /></label>
        {codeChanged && <div style={{ display: 'flex', gap: 8, fontSize: 13, color: 'var(--aci)', lineHeight: 1.45 }}><i className="ph ph-warning" style={{ marginTop: 2 }} /><span>Changing the barcode means the old label won’t scan anymore. Print a new label after saving. History moves to the new code.</span></div>}
        {ie.err && <div className="err"><i className="ph ph-warning-circle" />{ie.err}</div>}
        <button className="btn-p" type="submit"><i className="ph ph-check" />Save changes</button>
      </form>
      {ie.confirm ? (
        <div style={{ padding: 14, borderRadius: 'var(--radius-lg)', background: 'var(--bg)', boxShadow: '0 0 0 1px var(--aci)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 14, lineHeight: 1.45 }}>Delete <b style={{ fontWeight: 600 }}>{ie.name || ie.code}</b>?{cur && cur.status === 'out' ? ` It’s still checked out to ${cur.holder}.` : ''} Its tag will stop working. This can’t be undone. The history log keeps a record.</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button className="btn-p" style={{ height: 46, fontSize: 14 }} onClick={delItem}><i className="ph ph-trash" />Delete item</button>
            <button className="btn-s" style={{ height: 46, fontSize: 14 }} onClick={() => setIe({ confirm: false })}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="btn-s" style={{ color: 'var(--aci)' }} onClick={() => setIe({ confirm: true })}><i className="ph ph-trash" />Delete item</button>
      )}
    </>);
  } else if (ui.sheet === 'editPerson' && ui.edit) {
    const ed = ui.edit, crew = ed.kind === 'crew';
    const setEd = (p) => set(s => ({ edit: { ...s.edit, ...p } }));
    const holds = items.filter(i => i.status === 'out' && i.holder === ed.key).length;
    const save = async () => {
      const name = ed.name.trim().replace(/\s+/g, ' ');
      try {
        const r = crew
          ? await api(`/crew/${ed.key}`, { method: 'PATCH', body: { name, id: ed.id } })
          : await api('/roster', { method: 'PATCH', body: { from: ed.key, to: name } });
        setData(r); set({ sheet: null, edit: null }); toast(`Saved ${name}`);
      } catch (e) { setEd({ err: e.message }); }
    };
    const del = async () => {
      try {
        const r = crew ? await api(`/crew/${ed.key}`, { method: 'DELETE' }) : await api(`/roster/${encodeURIComponent(ed.key)}`, { method: 'DELETE' });
        setData(r); set({ sheet: null, edit: null }); toast(`Removed ${ed.name || ed.key}`);
      } catch (e) { setEd({ err: e.message, confirm: false }); }
    };
    sheet = (<>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div><div style={{ fontSize: 12, color: 'var(--aci)' }}>{crew ? 'Crew member' : 'Actor'}</div><div style={{ fontSize: 22, fontWeight: 500, marginTop: 2 }}>Edit {ed.key && !crew ? ed.key : (ed.name || ed.id)}</div></div>
        <button className="icon-btn" title="Close" style={{ width: 36, height: 36 }} onClick={() => set({ sheet: null, edit: null })}><i className="ph ph-x" /></button>
      </div>
      <form style={{ display: 'flex', flexDirection: 'column', gap: 12 }} onSubmit={e => { e.preventDefault(); save(); }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span className="lbl">{crew ? 'Full name' : 'Name'}</span>
          <input className="input" value={ed.name} onChange={e => setEd({ name: e.target.value, err: '' })} placeholder={crew ? 'First and last name' : 'Actor’s name'} autoComplete="off" /></label>
        {crew && <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span className="lbl">ID number{ed.owner ? ' · permanent admin' : ''}</span>
          <input className="input mono" disabled={ed.owner} value={ed.id} onChange={e => setEd({ id: e.target.value.replace(/\D/g, '').slice(0, 7), err: '' })} inputMode="numeric" style={{ letterSpacing: '.24em', opacity: ed.owner ? .6 : 1 }} /></label>}
        <div style={{ fontSize: 12, color: 'var(--mut)', lineHeight: 1.45 }}>Renaming also updates their name on gear they have out and in the history log.</div>
        {ed.err && <div className="err"><i className="ph ph-warning-circle" />{ed.err}</div>}
        <button className="btn-p" type="submit"><i className="ph ph-check" />Save changes</button>
      </form>
      {!(crew && (ed.owner || ed.self)) && (ed.confirm ? (
        <div style={{ padding: 14, borderRadius: 'var(--radius-lg)', background: 'var(--bg)', boxShadow: '0 0 0 1px var(--aci)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 14, lineHeight: 1.45 }}>Remove <b style={{ fontWeight: 600 }}>{ed.name || ed.key}</b>{crew ? ' from the crew list? They’ll be signed out.' : '?'}{holds ? ` They still have ${holds} item${holds > 1 ? 's' : ''} checked out. Those stay checked out to them.` : ''} Past history is kept.</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button className="btn-p" style={{ height: 46, fontSize: 14 }} onClick={del}><i className="ph ph-trash" />Remove</button>
            <button className="btn-s" style={{ height: 46, fontSize: 14 }} onClick={() => setEd({ confirm: false })}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="btn-s" style={{ color: 'var(--aci)' }} onClick={() => setEd({ confirm: true })}><i className="ph ph-trash" />{crew ? 'Remove from crew' : 'Remove actor'}</button>
      ))}
    </>);
  } else if (ui.sheet === 'scancode') {
    sheet = (<>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div><div style={{ fontSize: 12, color: 'var(--aci)' }}>Use existing barcode</div><div style={{ fontSize: 22, fontWeight: 500, marginTop: 2 }}>Scan the tag</div></div>
        <button className="icon-btn" title="Close" style={{ width: 36, height: 36 }} onClick={() => set({ sheet: null })}><i className="ph ph-x" /></button>
      </div>
      <div style={{ height: 300, display: 'flex' }}><Scanner paused={false} onScan={onCameraScan} hint="Point at the barcode" /></div>
    </>);
  } else if (ui.sheet === 'item' && !si) {
    sheet = (<>
      <div style={{ width: 44, height: 44, borderRadius: 999, background: 'var(--act)', color: 'var(--aci)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}><i className="ph ph-question" /></div>
      <div><div style={{ fontSize: 22, fontWeight: 500 }}>Unknown tag</div><div className="mono" style={{ fontSize: 14, color: 'var(--aci)', marginTop: 4, wordBreak: 'break-all' }}>{ui.scanned}</div></div>
      <div style={{ fontSize: 14, color: 'var(--mut)' }}>{admin ? 'This barcode isn’t registered yet.' : 'This barcode isn’t registered. Ask an admin to add it.'}</div>
      <div style={{ display: 'flex', gap: 8 }}>
        {admin && <button className="btn-p" style={{ height: 50, fontSize: 15, flex: 1 }} onClick={() => set({ sheet: null, screen: 'new', created: null, newMode: 'existing', newCode: ui.scanned, newErr: '' })}><i className="ph ph-plus" />Register it</button>}
        <button className="btn-s" style={{ flex: 1 }} onClick={() => set({ sheet: null })}>Scan again</button>
      </div>
    </>);
  } else if (ui.sheet === 'item' && si) {
    const inLoc = ui.inCustom.trim() || ui.inLoc, inVerb = si.status === 'in' ? 'Move' : 'Check in';
    const q = ui.outTo.trim().toLowerCase();
    sheet = (<>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}><div className="mono" style={{ fontSize: 12, color: 'var(--mut)' }}>{si.code} · {si.cat}</div><div style={{ fontSize: 24, fontWeight: 500, letterSpacing: '-.02em', marginTop: 2 }}>{si.name}</div></div>
        <button className="icon-btn" title="Details" onClick={() => openDetail(si.code)}><i className="ph ph-info" /></button>
      </div>
      <StatusCard item={si} />
      {ui.action && ui.action !== 'lookup' && (ui.verified === si.code
        ? <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: 'var(--aci)', padding: '0 4px' }}><i className="ph-fill ph-check-circle" />Tag scanned</div>
        : <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: 'var(--mut)', padding: '0 4px' }}><i className="ph ph-barcode" />You’ll scan the tag to confirm</div>)}
      {si.cond !== 'good' && <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, color: 'var(--aci)', padding: '0 4px' }}><i className="ph ph-wrench" style={{ marginTop: 2 }} /><span>{COND[si.cond]}{si.notes ? ` — ${si.notes}` : ''}</span></div>}
      {ui.action === 'lookup' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button className="btn-p" style={{ height: 50, fontSize: 15 }} onClick={() => set({ action: si.status === 'in' ? 'out' : 'in' })}><i className={si.status === 'in' ? 'ph ph-arrow-up-right' : 'ph ph-arrow-down-left'} />{si.status === 'in' ? 'Check out' : 'Check in'}</button>
          <button className="btn-s" onClick={() => si.status === 'in' ? set({ action: 'in' }) : openDetail(si.code)}><i className={si.status === 'in' ? 'ph ph-arrows-left-right' : 'ph ph-clock-counter-clockwise'} />{si.status === 'in' ? 'Move' : 'History'}</button>
        </div>
      )}
      {ui.action === 'conflict' && (<>
        <div style={{ fontSize: 14, lineHeight: 1.45, padding: '0 4px' }}>Still checked out to <b style={{ fontWeight: 600 }}>{si.holder}</b>. Hand it to {ui.batchTo} instead?</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button className="btn-p" style={{ height: 50, fontSize: 15 }} onClick={() => ui.verified === si.code ? checkoutBatch(si.code, ui.batchTo, true) : needScan({ type: 'batch', code: si.code, to: ui.batchTo, reassigned: true })}>{ui.verified === si.code ? 'Reassign' : 'Scan to reassign'}</button>
          <button className="btn-s" onClick={() => set({ sheet: null })}>Skip</button>
        </div>
      </>)}
      {ui.action === 'out' && (<>
        <span className="lbl" style={{ padding: '0 4px' }}>Check out to</span>
        <form onSubmit={e => { e.preventDefault(); confirmOut(); }}><input className="input" style={{ borderColor: 'var(--color-neutral-700)' }} value={ui.outTo} onChange={e => set({ outTo: e.target.value })} placeholder="Actor or crew member’s name" autoComplete="off" /></form>
        <div className="chips">{people.filter(n => !q || n.toLowerCase().includes(q)).slice(0, 8).map(n => <Chip key={n} on={n === ui.outTo} onClick={() => set({ outTo: n })}>{n}</Chip>)}</div>
        <button className="btn-p" disabled={ui.outTo.trim().length < 2} onClick={confirmOut}><i className={ui.verified === si.code ? 'ph ph-arrow-up-right' : 'ph ph-barcode'} />{ui.verified === si.code ? '' : 'Scan to '}{ui.outTo.trim().length > 1 ? `${ui.verified === si.code ? 'Check' : 'check'} out to ${ui.outTo.trim().split(' ')[0]}` : (ui.verified === si.code ? 'Check out' : 'check out')}</button>
      </>)}
      {ui.action === 'in' && (<>
        <span className="lbl" style={{ padding: '0 4px' }}>{si.status === 'in' ? 'Move it to' : 'Where is it going?'}</span>
        <div className="chips">{data.locs.map(n => <Chip key={n} style={{ height: 38, fontSize: 14 }} on={n === ui.inLoc && !ui.inCustom} onClick={() => set({ inLoc: n, inCustom: '' })}><i className="ph ph-map-pin" />{n}</Chip>)}</div>
        <input className="input" style={{ height: 46 }} value={ui.inCustom} onChange={e => set({ inCustom: e.target.value })} placeholder="Somewhere else…" />
        <span className="lbl" style={{ padding: '0 4px' }}>Condition</span>
        <Seg h={40} value={ui.inCond} onPick={k => set({ inCond: k })} opts={Object.keys(COND).map(k => ({ key: k, label: COND[k] }))} />
        {ui.inCond !== 'good' && <input className="input" style={{ height: 46, borderColor: 'var(--ac)' }} value={ui.inNote} onChange={e => set({ inNote: e.target.value })} placeholder="What’s wrong? (e.g. cable frayed)" />}
        <button className="btn-p" disabled={!inLoc} onClick={confirmIn}><i className={ui.verified === si.code ? 'ph ph-arrow-down-left' : 'ph ph-barcode'} />{ui.verified === si.code ? '' : 'Scan to '}{ui.verified === si.code ? inVerb : inVerb.toLowerCase()}{inLoc ? ` to ${inLoc}` : ''}</button>
      </>)}
    </>);
  }

  return (
    <div data-app="1" data-theme={theme} className="page"><div className={`phone${desk ? ' desk' : ''}`}>
      {desk && (
        <aside className="side">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 6px 18px' }}>
            <div style={{ width: 40, height: 40, borderRadius: 12, boxShadow: '0 0 0 1px var(--ac)', color: 'var(--aci)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, flex: 'none' }}><i className="ph ph-barcode" /></div>
            <div style={{ minWidth: 0 }}><div style={{ fontSize: 15, fontWeight: 500 }}>ATHS Stage Crew</div><div style={{ fontSize: 12, color: 'var(--mut)' }}>Inventory</div></div>
          </div>
          <nav style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {tabDefs.map(t => {
              const on = scr === t.key, isScan = t.key === 'scan';
              return (
                <button key={t.key} className={`side-item${on ? ' on' : ''}${isScan ? ' scan' : ''}`}
                  onClick={isScan ? () => openScan(ui.batchTo ? 'out' : 'any') : () => go(t.key)}>
                  <i className={`${on ? 'ph-fill' : 'ph'} ph-${t.icon}`} />{t.label}
                </button>
              );
            })}
          </nav>
          <div style={{ flex: 1 }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 6px 2px', borderTop: '1px solid var(--hr)' }}>
            <div style={{ width: 36, height: 36, flex: 'none', borderRadius: 999, background: 'var(--act)', boxShadow: '0 0 0 1px var(--ac)', color: 'var(--onac)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 500, fontSize: 12 }}>{ini(me.name)}</div>
            <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 14, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{me.name}</div><div style={{ fontSize: 11, color: admin ? 'var(--aci)' : 'var(--fnt)' }}>{admin ? 'Admin' : 'Crew'}</div></div>
            {themeBtn}
            <button className="icon-btn" title="Sign out" onClick={logout}><i className="ph ph-sign-out" /></button>
          </div>
        </aside>
      )}
      {desk ? <main className="main">{body}</main> : body}
      {detailPanel}
      {!desk && <div className="tabbar">
        {tabDefs.map(t => {
          const on = scr === t.key || (t.key === 'inventory' && scr === 'detail' && ui.prev === 'inventory');
          const isScan = t.key === 'scan';
          return (
            <button key={t.key} className="tab" style={{ color: isScan ? 'var(--aci)' : on ? 'var(--ink)' : 'var(--fnt)' }}
              onClick={isScan ? () => openScan(ui.batchTo ? 'out' : 'any') : () => go(t.key)}>
              <span style={{ width: isScan ? (tabDefs.length > 5 ? 52 : 60) : (tabDefs.length > 5 ? 44 : 52), background: isScan ? 'var(--act)' : on ? 'var(--sf)' : 'transparent', boxShadow: isScan ? '0 0 0 1px var(--ac), 0 0 16px color-mix(in srgb, var(--ac) 40%, transparent)' : on ? '0 0 0 1px var(--hr)' : 'none' }}>
                <i className={`${on ? 'ph-fill' : 'ph'} ph-${t.icon}`} /></span>{t.label}
            </button>
          );
        })}
      </div>}
      {sheet && (
        <div className="sheet-wrap">
          <div className="sheet-bg" onClick={() => set({ sheet: null, pendingCode: null, verify: null })} />
          <div className="sheet"><div style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 999, background: 'var(--color-neutral-700)', flex: 'none' }} />{sheet}</div>
        </div>
      )}
      {ui.toast && <div className="toast" key={ui.toast}><i className="ph-fill ph-check-circle" style={{ fontSize: 20, color: 'var(--ac)' }} />{ui.toast}</div>}
    </div></div>
  );
}
