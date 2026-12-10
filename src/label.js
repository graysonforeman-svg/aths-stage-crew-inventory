// Code 39 encoding + Nelko PM220 label rendering (203 dpi = 8 px/mm)
const C39 = {'0':'nnnwwnwnn','1':'wnnwnnnnw','2':'nnwwnnnnw','3':'wnwwnnnnn','4':'nnnwwnnnw','5':'wnnwwnnnn','6':'nnwwwnnnn','7':'nnnwnnwnw','8':'wnnwnnwnn','9':'nnwwnnwnn','A':'wnnnnwnnw','B':'nnwnnwnnw','C':'wnwnnwnnn','D':'nnnnwwnnw','E':'wnnnwwnnn','F':'nnwnwwnnn','G':'nnnnnwwnw','H':'wnnnnwwnn','I':'nnwnnwwnn','J':'nnnnwwwnn','K':'wnnnnnnww','L':'nnwnnnnww','M':'wnwnnnnwn','N':'nnnnwnnww','O':'wnnnwnnwn','P':'nnwnwnnwn','Q':'nnnnnnwww','R':'wnnnnnwwn','S':'nnwnnnwwn','T':'nnnnwnwwn','U':'wwnnnnnnw','V':'nwwnnnnnw','W':'wwwnnnnnn','X':'nwnnwnnnw','Y':'wwnnwnnnn','Z':'nwwnwnnnn','-':'nwnnnnwnw','.':'wwnnnnwnn',' ':'nwwnnnwnn','$':'nwnwnwnnn','/':'nwnwnnnwn','+':'nwnnnwnwn','%':'nnnwnwnwn','*':'nwnnwnwnn'};

export const SIZES = { '50x30': [50, 30], '40x30': [40, 30], '30x20': [30, 20] };

export function modules(text) {
  const s = '*' + String(text || '').toUpperCase().slice(0, 24) + '*', out = [];
  for (const ch of s) { const p = C39[ch] || C39['-']; for (let i = 0; i < 9; i++) out.push([p[i] === 'w' ? 3 : 1, i % 2 === 0]); out.push([1, false]); }
  out.pop(); // no trailing inter-character gap
  return out;
}

// Proportional bars for on-screen previews
export function bars(text, ink) {
  if (!text) return [];
  const m = modules(text), tot = m.reduce((a, x) => a + x[0], 0);
  return m.map(([u, b]) => ({ w: (u / tot * 100).toFixed(3) + '%', bg: b ? (ink || '#111') : 'transparent' }));
}

export async function renderLabel(item, sizeKey) {
  const [mw, mh] = SIZES[sizeKey] || SIZES['50x30'];
  const W = mw * 8, H = mh * 8;
  try { await Promise.all([document.fonts.load('800 20px Inter'), document.fonts.load('600 20px "JetBrains Mono"')]); } catch {}
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#000';
  const pad = Math.round(W * 0.05), nameH = Math.round(H * 0.15), codeH = Math.round(H * 0.12);
  g.textBaseline = 'top';
  g.font = `800 ${nameH}px Inter, sans-serif`;
  let nm = item.name.toUpperCase();
  while (g.measureText(nm).width > W - 2 * pad && nm.length > 3) nm = nm.slice(0, -2) + '…';
  g.fillText(nm, pad, pad);
  // Barcode: integer pixel modules, centered so both sides keep a quiet zone
  const m = modules(item.code), units = m.reduce((a, x) => a + x[0], 0);
  const n = Math.max(1, Math.floor((W - 2 * pad) / units));
  const top = pad + nameH + Math.round(H * 0.05), bh = H - top - codeH - pad - Math.round(H * 0.04);
  let x = Math.round((W - units * n) / 2);
  m.forEach(([u, b]) => { if (b) g.fillRect(x, top, u * n, bh); x += u * n; });
  g.font = `600 ${codeH}px "JetBrains Mono", monospace`;
  const cw = g.measureText(item.code).width;
  g.fillText(item.code, Math.max(pad, (W - cw) / 2), H - pad - codeH);
  return new Promise(res => c.toBlob(res, 'image/png'));
}

// On phones: opens the share sheet so the PNG can go straight to the Nelko app (or Save Image).
// Elsewhere: downloads the file.
export async function saveLabel(item, sizeKey) {
  const blob = await renderLabel(item, sizeKey);
  const fname = `${item.code}_${sizeKey}mm.png`;
  const file = new File([blob], fname, { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    try { await navigator.share({ files: [file], title: `${item.code} label` }); return 'shared'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = fname;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'downloaded';
}

// Desktop: print straight to an installed label printer (e.g. Nelko PM220 driver) at the exact label size.
export async function printLabels(list, sizeKey) {
  const [mw, mh] = SIZES[sizeKey] || SIZES['50x30'];
  const urls = await Promise.all(list.map(async it => URL.createObjectURL(await renderLabel(it, sizeKey))));
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  const doc = f.contentDocument;
  doc.open();
  doc.write(`<!doctype html><html><head><style>@page{size:${mw}mm ${mh}mm;margin:0}html,body{margin:0;padding:0}img{display:block;width:${mw}mm;height:${mh}mm;page-break-after:always;image-rendering:pixelated}img:last-child{page-break-after:auto}</style></head><body>${urls.map(u => `<img src="${u}">`).join('')}</body></html>`);
  doc.close();
  await Promise.all([...doc.images].map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; })));
  f.contentWindow.focus();
  f.contentWindow.print();
  setTimeout(() => { f.remove(); urls.forEach(u => URL.revokeObjectURL(u)); }, 60000);
}
