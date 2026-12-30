import { RANGE_LOW, RANGE_HIGH, noteName, isBlack } from './music.js';
import { playKey, acquireMic, releaseMic, onPitch, onMicState } from './audio.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let cleanups = [];
export const onLeave = (fn) => cleanups.push(fn);
export function runCleanups() {
  const list = cleanups;
  cleanups = [];
  list.forEach((fn) => fn());
}

export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 7000 : 3200);
}

export async function tryMic(owner) {
  try { await acquireMic(owner); return true; }
  catch (e) { toast(e.message, 'error'); return false; }
}

// Mic owned by the current view; released on leave even if permission was pending.
export function viewMic(owner) {
  let alive = true;
  onLeave(() => { alive = false; releaseMic(owner); });
  return {
    async on() { const ok = await tryMic(owner); if (!alive) { releaseMic(owner); return false; } return ok; },
    off() { releaseMic(owner); },
  };
}
export const listen = (fn) => onLeave(onPitch(fn));
export const watchMic = (fn) => onLeave(onMicState(fn));

export function noteOptions(sel, lo = RANGE_LOW, hi = RANGE_HIGH, flats = false) {
  let h = '';
  for (let m = lo; m <= hi; m++) h += `<option value="${m}"${m === sel ? ' selected' : ''}>${noteName(m, flats)}</option>`;
  return h;
}

// Horizontal bar showing a range against F2–D5 and the comfort zone.
export function rangeBar(lo, hi, zone, ghost = null) {
  const min = Math.min(RANGE_LOW, lo, ghost?.[0] ?? 99), max = Math.max(RANGE_HIGH, hi, ghost?.[1] ?? 0);
  const pct = (m) => ((m - min) / (max - min)) * 100;
  const seg = (a, b, cls) => `<i class="${cls}" style="left:${pct(a)}%;width:${Math.max(1.5, pct(b) - pct(a))}%"></i>`;
  return `<div class="rbar" aria-hidden="true">${seg(zone.lo, zone.hi, 'zone')}${ghost ? seg(ghost[0], ghost[1], 'ghost') : ''}${seg(lo, hi, 'span')}</div>`;
}

export function keyboard(el, { zone, onKey } = {}) {
  const whites = [];
  for (let m = RANGE_LOW; m <= RANGE_HIGH; m++) if (!isBlack(m)) whites.push(m);
  const w = 100 / whites.length;
  let h = '', i = 0;
  for (let m = RANGE_LOW; m <= RANGE_HIGH; m++) {
    const out = zone && (m < zone.lo || m > zone.hi) ? ' out' : '';
    const name = noteName(m);
    if (isBlack(m)) h += `<button class="key black${out}" data-m="${m}" aria-label="${name}" style="left:${i * w - w * 0.32}%;width:${w * 0.64}%"></button>`;
    else { h += `<button class="key white${out}" data-m="${m}" aria-label="${name}" style="left:${i * w}%;width:${w}%"><span>${name.startsWith('C') || m === RANGE_LOW || m === RANGE_HIGH ? name : ''}</span></button>`; i++; }
  }
  el.innerHTML = `<div class="keys">${h}</div>`;
  const key = (m) => el.querySelector(`[data-m="${m}"]`);
  el.firstChild.addEventListener('click', (e) => {
    const k = e.target.closest('.key');
    if (!k) return;
    const m = +k.dataset.m;
    playKey(m);
    k.classList.add('hit');
    setTimeout(() => k.classList.remove('hit'), 350);
    onKey?.(m);
  });
  let lit = null;
  return {
    light(m) {
      const k = m ? key(Math.round(m)) : null;
      if (k === lit) return;
      lit?.classList.remove('lit');
      k?.classList.add('lit');
      lit = k;
    },
  };
}

export function fitCanvas(cv) {
  const r = cv.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, r.width, r.height);
  return { g, w: r.width, h: r.height };
}

export const C = { ink: '#1d1a1b', mute: '#8a8184', line: 'rgba(29,26,27,.09)', rose: '#c2456b', roseSoft: 'rgba(194,69,107,.22)', sage: '#3f7d63', sageSoft: 'rgba(63,125,99,.25)' };

export function drawLanes(g, w, lo, hi, y, flats = false) {
  g.font = '11px system-ui, sans-serif';
  g.textBaseline = 'middle';
  const gap = Math.abs(y(lo) - y(lo + 1));
  let lastY = Infinity;
  for (let m = Math.ceil(lo); m <= hi; m++) {
    const major = m % 12 === 0 || m % 12 === 7;
    if (gap < 9 && !major) continue;
    g.fillStyle = C.line;
    g.fillRect(0, y(m), w, 1);
    if ((gap >= 14 || major || (gap >= 9 && !isBlack(m))) && lastY - y(m) >= 13 && y(m) > 6) { g.fillStyle = C.mute; g.fillText(noteName(m, flats), 6, y(m)); lastY = y(m); }
  }
}

export function drawTrace(g, pts, color, width = 3) {
  g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath();
  let prev = null;
  for (const p of pts) {
    if (!p) { prev = null; continue; }
    if (!prev || Math.abs(p.m - prev.m) > 5) { g.moveTo(p.x, p.y); g.lineTo(p.x + 0.1, p.y); } else g.lineTo(p.x, p.y);
    prev = p;
  }
  g.stroke();
}

export function tunerHTML() {
  return `<div class="tuner"><div class="tnote">–</div><div class="tmeter"><i class="tmid"></i><b class="tneedle"></b></div><div class="thint">Listening…</div></div>`;
}

export function bindTuner(el, { flats = false, tol = 40 } = {}) {
  const note = $('.tnote', el), needle = $('.tneedle', el), hint = $('.thint', el), box = $('.tuner', el);
  let last = 0, smooth = 0;
  return (f) => {
    if (!f.midi) {
      if (f.now - last > 600) { note.textContent = '–'; hint.textContent = 'Listening…'; box.className = 'tuner'; }
      return;
    }
    last = f.now;
    const n = Math.round(f.midi), cents = (f.midi - n) * 100;
    smooth = Math.abs(cents - smooth) > 40 ? cents : smooth * 0.6 + cents * 0.4;
    note.textContent = noteName(n, flats);
    needle.style.left = 50 + smooth + '%';
    const ok = Math.abs(smooth) <= Math.min(tol, 20);
    box.className = 'tuner ' + (ok ? 'ok' : 'off');
    hint.textContent = ok ? 'In tune' : `${Math.round(Math.abs(smooth))} cents ${smooth < 0 ? 'flat' : 'sharp'}`;
  };
}

export function confirmDialog(msg, action = 'Delete') {
  return new Promise((res) => {
    const d = document.createElement('dialog');
    d.innerHTML = `<p>${esc(msg)}</p><div class="row end"><button class="btn ghost" value="no">Cancel</button><button class="btn danger" value="yes">${esc(action)}</button></div>`;
    document.body.append(d);
    const close = (v) => { d.close(); d.remove(); res(v); };
    d.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) close(b.value === 'yes'); });
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(false); });
    d.showModal();
  });
}

export const fmtDate = (s) => new Date(s.length === 10 ? s + 'T12:00' : s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
export const fmtStamp = (t) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
