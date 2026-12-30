import { RANGE_LOW, RANGE_HIGH, noteName } from './music.js';
import { createHoldTracker } from './pitch.js';
import { state, save, today, markDone } from './store.js';
import { allSongs } from './model.js';
import { $, esc, toast, rangeBar, noteOptions, keyboard, viewMic, listen, tunerHTML, bindTuner, fitCanvas, drawLanes, drawTrace, C, fmtDate } from './ui.js';

export const MIN_SPAN = 7;

export function saveZone(lo, hi) {
  state.zone = { lo, hi };
  state.checks = state.checks.filter((c) => c.date !== today());
  state.checks.push({ date: today(), lo, hi });
  state.checks = state.checks.slice(-365);
  markDone('range');
  save();
}

export function voiceView(root) {
  root.innerHTML = `<header class="head"><h1>your voice</h1><p>Check in with your range each day. Drills and song keys follow whatever feels comfortable.</p></header>
  <div class="split flip">
    <div class="stack">
      <section class="card"><div class="row between"><h2>live pitch</h2><button class="btn primary" id="micbtn">Turn on mic</button></div>
        <div id="tun">${tunerHTML()}</div><canvas id="trace" class="trace" aria-label="Pitch over the last few seconds"></canvas></section>
      <section class="card"><h2>keyboard</h2><p class="muted small">Tap a key to hear it. The lit key is the note you’re singing.</p><div id="kb" class="kbwrap"></div></section>
      <section class="card"><h2>history</h2><div id="hist"></div></section>
    </div>
    <aside class="stack">
      <section class="card" id="check"></section>
    </aside>
  </div>`;
  const el = (x) => $('#' + x, root);
  const mic = viewMic('voice');
  const tune = bindTuner(el('tun'), { tol: state.tol });
  let on = false, kb, hist = [], center = (state.zone.lo + state.zone.hi) / 2, check = null;
  const hold = createHoldTracker(800);

  const idle = () => { $('.tnote', root).textContent = '–'; $('.thint', root).textContent = 'Mic is off'; $('.tuner', root).className = 'tuner'; };
  idle();
  const drawKb = () => (kb = keyboard(el('kb'), { zone: state.zone }));

  async function setMic(v) {
    if (v) { on = await mic.on(); if (on) $('.thint', root).textContent = 'Listening…'; }
    else { mic.off(); on = false; idle(); kb.light(0); hist = []; drawTraceNow(); if (check) { check = null; drawCheck(); } }
    el('micbtn').textContent = on ? 'Turn off mic' : 'Turn on mic';
    return on;
  }
  el('micbtn').onclick = () => setMic(!on);

  function drawTraceNow() {
    const { g, w, h } = fitCanvas(el('trace'));
    const lo = center - 9, hi = center + 9, Y = (m) => h - 6 - ((m - lo) / (hi - lo)) * (h - 12);
    drawLanes(g, w, lo, hi, Y);
    const N = 180;
    drawTrace(g, hist.map((m, i) => (m ? { m, x: w - 10 - ((hist.length - 1 - i) / N) * (w - 50), y: Y(m) } : null)), C.rose);
  }

  listen((f) => {
    if (!on) return;
    tune(f); kb.light(f.midi);
    hist.push(f.midi); if (hist.length > 180) hist.shift();
    if (f.midi && Math.abs(f.midi - center) > 6) center += (f.midi - center) * 0.15;
    drawTraceNow();
    if (check) stepCheck(f);
  });

  // ----- range check -----
  function drawCheck() {
    const z = state.zone;
    if (!check) {
      const fits = allSongs().filter((s) => s.fits).length;
      el('check').innerHTML = `<h2>comfort zone</h2><div class="zonebig">${noteName(z.lo)} – ${noteName(z.hi)}</div>
        ${rangeBar(z.lo, z.hi, { lo: RANGE_LOW, hi: RANGE_HIGH })}
        <div class="row between small muted"><span>F2</span><span>D5</span></div>
        <p class="muted">${fits} of 12 songs fit inside this zone.</p>
        <button class="btn primary block" id="startcheck">Check my range</button>
        <details><summary>Set it by hand</summary>
          <div class="two"><label>Lowest<select id="zlo">${noteOptions(z.lo)}</select></label><label>Highest<select id="zhi">${noteOptions(z.hi)}</select></label></div>
          <div class="row wrap"><button class="btn small primary" id="zsave">Save zone</button><button class="btn small ghost" id="zreset">Reset to F2–D5</button></div></details>`;
      el('startcheck').onclick = async () => { if (on || (await setMic(true))) { check = { step: 'lo', lo: null, hi: null }; hold.reset(); drawCheck(); } };
      el('zsave').onclick = () => commit(+el('zlo').value, +el('zhi').value);
      el('zreset').onclick = () => { state.zone = { lo: RANGE_LOW, hi: RANGE_HIGH }; save(); refresh(); toast('Using your full F2–D5 range.'); };
      return;
    }
    if (check.step === 'review') {
      el('check').innerHTML = `<h2>today’s range</h2><div class="zonebig">${noteName(check.lo)} – ${noteName(check.hi)}</div>
        <div class="two"><label>Lowest<select id="zlo">${noteOptions(check.lo)}</select></label><label>Highest<select id="zhi">${noteOptions(check.hi)}</select></label></div>
        <div class="row wrap"><button class="btn primary" id="zsave">Save</button><button class="btn ghost" id="again">Try again</button></div>`;
      el('zsave').onclick = () => commit(+el('zlo').value, +el('zhi').value);
      el('again').onclick = () => { check = { step: 'lo', lo: null, hi: null }; hold.reset(); drawCheck(); };
      return;
    }
    const low = check.step === 'lo';
    el('check').innerHTML = `<p class="eyebrow">Step ${low ? 1 : 2} of 2</p><h2>${low ? 'your lowest easy note' : 'your highest easy note'}</h2>
      <p class="muted">Slide ${low ? 'down' : 'up'} on “ah” and hold each note for a moment. Stop where it starts to feel like work.</p>
      <div class="zonebig" id="cval">–</div><div class="meter"><i id="cmeter"></i></div><p class="small muted" id="cmsg">Hold a steady note…</p>
      <div class="row wrap"><button class="btn primary" id="cnext" disabled>${low ? 'Next' : 'Finish'}</button><button class="btn ghost" id="ccancel">Cancel</button></div>`;
    el('ccancel').onclick = () => { check = null; drawCheck(); };
    el('cnext').onclick = () => {
      if (low) { check.step = 'hi'; hold.reset(); }
      else {
        check.lo = Math.max(RANGE_LOW, Math.min(RANGE_HIGH, check.lo));
        check.hi = Math.max(RANGE_LOW, Math.min(RANGE_HIGH, check.hi));
        check.step = 'review';
      }
      drawCheck();
    };
  }

  function stepCheck(f) {
    if (check.step === 'review') return;
    const r = hold.push(f.midi, f.now);
    el('cmeter').style.width = r.progress * 100 + '%';
    if (r.note === null) return;
    const k = check.step;
    if (k === 'hi' && r.note <= check.lo) { el('cmsg').textContent = `Go higher than ${noteName(check.lo)}.`; return; }
    check[k] = check[k] === null ? r.note : k === 'lo' ? Math.min(check[k], r.note) : Math.max(check[k], r.note);
    el('cval').textContent = noteName(check[k]);
    el('cnext').disabled = false;
    const out = check[k] < RANGE_LOW || check[k] > RANGE_HIGH;
    el('cmsg').textContent = out ? 'That’s beyond F2–D5, so the lab will stop at its limit.' : 'Got it. Keep going or move on.';
  }

  function commit(lo, hi) {
    if (hi - lo < MIN_SPAN) return toast(`Choose a zone at least ${MIN_SPAN} half steps wide so drills have room.`, 'error');
    saveZone(lo, hi); check = null; refresh(); toast(`Comfort zone set to ${noteName(lo)}–${noteName(hi)}.`);
  }
  function refresh() {
    drawCheck(); drawKb();
    el('hist').innerHTML = state.checks.length ? `<ul class="hist">${state.checks.slice(-8).reverse().map((c) => `<li><span class="small muted">${esc(fmtDate(c.date))}</span>${rangeBar(c.lo, c.hi, { lo: RANGE_LOW, hi: RANGE_HIGH })}<strong class="small">${noteName(c.lo)}–${noteName(c.hi)}</strong></li>`).join('')}</ul>` : '<p class="muted">Your daily checks will collect here.</p>';
  }
  refresh(); drawTraceNow();
}
