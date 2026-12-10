import React, { useEffect, useRef, useState } from 'react';

const NATIVE_FORMATS = ['code_39', 'code_128', 'code_93', 'codabar', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'qr_code', 'data_matrix'];

async function nativeDetector() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const supported = await window.BarcodeDetector.getSupportedFormats();
    if (!supported.includes('code_39')) return null;
    return new window.BarcodeDetector({ formats: NATIVE_FORMATS.filter(f => supported.includes(f)) });
  } catch { return null; }
}

// Live camera viewport that reports decoded barcodes. `paused` keeps the camera on but ignores reads.
export default function Scanner({ paused, onScan, hint, children }) {
  const video = useRef(null);
  const pausedRef = useRef(paused);
  const last = useRef({ code: '', t: 0 });
  const [status, setStatus] = useState('starting');
  const [attempt, setAttempt] = useState(0);
  // When a sheet closes, restart the repeat window so a tag still in view doesn't pop it right back open.
  if (pausedRef.current && !paused) last.current = { ...last.current, t: Date.now() };
  pausedRef.current = paused;

  useEffect(() => {
    let stopped = false, stream = null, timer = null, zxControls = null;
    const emit = (raw) => {
      const code = String(raw || '').trim();
      if (!code || pausedRef.current) return;
      const now = Date.now();
      if (code === last.current.code && now - last.current.t < 5000) return;
      last.current = { code, t: now };
      onScan(code);
    };
    (async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { setStatus('insecure'); return; }
      setStatus('starting');
      const constraints = { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } };
      try {
        const det = await nativeDetector();
        if (det) {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
          if (stopped) return;
          video.current.srcObject = stream;
          await video.current.play().catch(() => {});
          setStatus('live');
          const tick = async () => {
            if (stopped) return;
            if (!pausedRef.current && video.current && video.current.readyState >= 2) {
              try { const r = await det.detect(video.current); if (r && r[0]) emit(r[0].rawValue); } catch {}
            }
            timer = setTimeout(tick, 120);
          };
          tick();
        } else {
          const [{ BrowserMultiFormatReader }, { DecodeHintType, BarcodeFormat }] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
          const hints = new Map();
          hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_39, BarcodeFormat.CODE_128, BarcodeFormat.CODE_93, BarcodeFormat.CODABAR, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.ITF, BarcodeFormat.QR_CODE]);
          hints.set(DecodeHintType.TRY_HARDER, true);
          const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 100 });
          if (stopped) return;
          zxControls = await reader.decodeFromConstraints(constraints, video.current, (res) => { if (res) emit(res.getText()); });
          if (stopped) { zxControls.stop(); return; }
          setStatus('live');
        }
      } catch (e) {
        if (stopped) return;
        setStatus(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : e && e.name === 'NotFoundError' ? 'nocam' : 'error');
      }
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (zxControls) try { zxControls.stop(); } catch {}
      if (stream) stream.getTracks().forEach(t => t.stop());
      const v = video.current;
      if (v && v.srcObject) { try { v.srcObject.getTracks().forEach(t => t.stop()); } catch {} v.srcObject = null; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const msg = {
    denied: 'Camera access was blocked. Allow the camera for this site in your browser settings, then try again.',
    insecure: 'The camera needs a secure (https) connection.',
    nocam: 'No camera found on this device. Type the code below instead.',
    error: 'Couldn’t start the camera.',
  }[status];

  const B = 'var(--color-accent-300)';
  return (
    <div className="camera">
      <video ref={video} playsInline muted autoPlay style={{ opacity: status === 'live' ? 1 : 0 }} />
      {status !== 'live' && <div className="mono" style={{ position: 'absolute', top: 12, left: 14, fontSize: 11, color: 'var(--color-neutral-600)' }}>{status === 'starting' ? 'starting camera…' : 'camera off'}</div>}
      <div style={{ position: 'absolute', left: '12%', right: '12%', top: '24%', bottom: '24%' }}>
        <div className="bracket" style={{ left: 0, top: 0, borderLeftWidth: 3, borderTopWidth: 3, borderRadius: '14px 0 0 0', borderColor: B }} />
        <div className="bracket" style={{ right: 0, top: 0, borderRightWidth: 3, borderTopWidth: 3, borderRadius: '0 14px 0 0', borderColor: B }} />
        <div className="bracket" style={{ left: 0, bottom: 0, borderLeftWidth: 3, borderBottomWidth: 3, borderRadius: '0 0 0 14px', borderColor: B }} />
        <div className="bracket" style={{ right: 0, bottom: 0, borderRightWidth: 3, borderBottomWidth: 3, borderRadius: '0 0 14px 0', borderColor: B }} />
        {status === 'live' && !paused && <div style={{ position: 'absolute', left: '4%', right: '4%', height: 2, borderRadius: 2, background: B, boxShadow: '0 0 14px 2px color-mix(in srgb, var(--color-accent) 70%, transparent)', animation: 'scanline 1.8s ease-in-out infinite alternate' }} />}
      </div>
      {msg && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, textAlign: 'center', background: 'rgba(15,16,25,.72)' }}>
          <i className="ph ph-camera-slash" style={{ fontSize: 28, color: 'var(--color-accent-300)' }} />
          <div style={{ fontSize: 14, color: 'var(--color-neutral-200)', lineHeight: 1.45, maxWidth: 260 }}>{msg}</div>
          {status !== 'insecure' && status !== 'nocam' && <button className="btn-s" style={{ height: 40, borderRadius: 999, color: '#e9e9ed', borderColor: '#595d6c' }} onClick={() => setAttempt(a => a + 1)}><i className="ph ph-arrow-clockwise" />Try again</button>}
        </div>
      )}
      <div style={{ position: 'absolute', left: '50%', bottom: 14, transform: 'translateX(-50%)', padding: '6px 12px', borderRadius: 999, background: 'rgba(22,24,38,.8)', fontSize: 13, color: 'var(--color-neutral-200)', whiteSpace: 'nowrap' }}>{hint}</div>
      {children}
    </div>
  );
}
