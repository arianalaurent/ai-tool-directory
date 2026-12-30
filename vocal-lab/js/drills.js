import { DRILLS, FOCUSES, SONGS, drillById, buildPattern, targetAt, scoreFrames, feedback } from './data.js';
import { RANGE_LOW, RANGE_HIGH, drillRoots, keyName, noteName, pcName, usesFlats, degree, SCALES } from './music.js';
import { audioCtx, createVoice } from './audio.js';
import { state, save, addLog, markDone, today } from './store.js';
import { song, sessionPlan } from './model.js';
import { $, $$, esc, onLeave, viewMic, listen, fitCanvas, drawLanes, drawTrace, C } from './ui.js';

const best = (id) => {
  const s = state.log.filter((l) => l.kind === 'drill' && l.id === id && l.score != null).map((l) => l.score);
  return s.length ? Math.max(...s) : null;
};

export function drillsView(root, focus) {
  const f = FOCUSES[focus] ? focus : 'all';
  const groups = Object.keys(FOCUSES).filter((k) => f === 'all' || k === f);
  root.innerHTML = `
    <header class="head"><h1>drills</h1><p>Warm-ups and exercises that stay inside ${noteName(state.zone.lo)}–${noteName(state.zone.hi)}.</p></header>
    <nav class="chips" aria-label="Filter drills">
      <a href="#/drills" class="chip ${f === 'all' ? 'on' : ''}">All</a>
      ${Object.entries(FOCUSES).map(([k, v]) => `<a href="#/drills/${k}" class="chip ${f === k ? 'on' : ''}">${v.name}</a>`).join('')}
    </nav>
    ${groups.map((k) => `<section class="group"><h2>${FOCUSES[k].name.toLowerCase()}</h2><p class="muted">${FOCUSES[k].blurb}</p>
      <div class="grid">${DRILLS.filter((d) => d.focus === k).map((d) => {
        const b = best(d.id), n = state.log.filter((l) => l.id === d.id).length;
        return `<a class="card link" href="#/drill/${d.id}"><h3>${d.name}</h3><p class="muted">${d.tip}</p>
        <div class="meta"><span class="tag">“${d.sound}”</span>${b != null ? `<span class="tag good">Best ${b}%</span>` : n ? `<span class="tag good">Done ${n}×</span>` : ''}</div></a>`;
      }).join('')}</div></section>`).join('')}`;
}

function nextLink() {
  const { steps } = sessionPlan();
  const done = state.done[today()] || [];
  const n = steps.find((s) => !done.includes(s.id));
  if (!n) return `<a class="btn" href="#/">Back to today</a>`;
  return n.song ? `<a class="btn" href="#/song/${n.song.id}?plan=1">Next: ${esc(n.song.title)}</a>` : `<a class="btn" href="#/drill/${n.drill.id}?plan=1">Next: ${n.drill.name}</a>`;
}

function complete(d) {
  const step = sessionPlan().steps.find((s) => s.drill?.id === d.id);
  if (step) markDone(step.id);
}

export function drillView(root, id, q) {
  const d = drillById(id);
  if (!d) { root.innerHTML = `<header class="head"><h1>drill not found</h1><p><a href="#/drills">See all drills</a></p></header>`; return; }
  const plan = q.get('plan') === '1';
  const back = plan ? `<a class="back" href="#/">← Today’s session</a>` : `<a class="back" href="#/drills/${d.focus}">← ${FOCUSES[d.focus].name}</a>`;
  root.innerHTML = `${back}<header class="head"><h1>${d.name.toLowerCase()}</h1><p>${d.tip}</p></header><div id="stage"></div>`;
  const stage = $('#stage', root);
  if (d.kind === 'breath') return breathDrill(stage, d, plan);

  const linked = song(q.get('song')) || (plan ? sessionPlan().song : null);
  const cfg = { song: linked?.id || '', pc: linked ? linked.pkey.pc : 0, mode: linked ? linked.pkey.mode : 'major', bpm: d.bpm, dir: d.dir, reps: d.reps, lock: false, guide: false, full: false, mic: true };

  stage.innerHTML = `
  <div class="split">
    <section class="card stage">
      <div class="stagebar"><div><div class="phase" id="phase">Ready</div><div class="muted" id="sub"></div></div><div class="big" id="live"></div></div>
      <canvas id="roll" class="roll" aria-label="Target notes and your pitch"></canvas>
      <div class="row"><button class="btn primary" id="go">Start</button><button class="btn" id="hear">Hear it</button><button class="btn ghost" id="skip" hidden>Skip round</button></div>
      <div id="result" aria-live="polite"></div>
    </section>
    <aside class="card settings">
      <label>Song key<select id="song"><option value="">Choose my own</option>${SONGS.map((s) => `<option value="${s.id}">${esc(s.title)}</option>`).join('')}</select></label>
      <div class="two"><label>Key<select id="pc"></select></label><label>Scale<select id="mode"><option value="major">Major</option><option value="minor">Minor</option></select></label></div>
      <label>Direction<select id="dir"><option value="up">Climb by half steps</option><option value="down">Descend by half steps</option><option value="hold">Stay in one key</option></select></label>
      <label class="check"><input type="checkbox" id="lock"> Only use this exact key</label>
      <label><span>Tempo <output id="bpmv"></output></span><input type="range" id="bpm" min="40" max="160" step="2"></label>
      <label><span>Rounds <output id="repsv"></output></span><input type="range" id="reps" min="1" max="16"></label>
      <label>Scoring<select id="tol"><option value="50">Relaxed (±50 cents)</option><option value="40">Standard (±40 cents)</option><option value="25">Strict (±25 cents)</option></select></label>
      <label class="check"><input type="checkbox" id="guide"> Play my notes while I sing</label>
      <label class="check"><input type="checkbox" id="mic" checked> Listen with the microphone</label>
      ${state.zone.lo > RANGE_LOW || state.zone.hi < RANGE_HIGH ? `<label class="check"><input type="checkbox" id="full"> Use my full F2–D5 range</label>` : ''}
    </aside>
  </div>`;

  const el = (s) => $('#' + s, stage);
  const mic = viewMic('drill');
  let run = null, raf = 0, starting = false, alive = true;

  function setup() {
    const pat = buildPattern(d, cfg.mode, cfg.bpm);
    const s = song(cfg.song);
    let lo = cfg.full ? RANGE_LOW : state.zone.lo, hi = cfg.full ? RANGE_HIGH : state.zone.hi;
    const width = pat.span[1] - pat.span[0];
    let start = null;
    if (s) {
      const slo = Math.max(lo, s.lo + s.shift), shi = Math.min(hi, s.hi + s.shift);
      if (shi - slo >= width && !d.zone) { lo = slo; hi = shi; }
      start = Math.round((slo + shi) / 2 - (pat.span[0] + pat.span[1]) / 2);
    }
    if (d.zone === 'high') start = hi - pat.span[1] - Math.min(cfg.reps - 1, 7);
    if (d.zone === 'low') start = lo - pat.span[0] + Math.min(cfg.reps - 1, 7);
    if (!s && !d.zone) start = Math.round(lo + (hi - lo) * 0.55 - (pat.span[0] + pat.span[1]) / 2);
    const roots = drillRoots({ lo, hi, span: pat.span, pc: cfg.pc, lock: cfg.lock, dir: cfg.dir, reps: cfg.reps, start });
    return { pat, roots, lo, hi, width };
  }

  function sync() {
    el('song').value = cfg.song;
    const flats = usesFlats(cfg);
    el('pc').innerHTML = Array.from({ length: 12 }, (_, i) => `<option value="${i}"${i === cfg.pc ? ' selected' : ''}>${pcName(i, usesFlats({ pc: i, mode: cfg.mode }))}</option>`).join('');
    el('mode').value = cfg.mode; el('dir').value = cfg.dir; el('dir').disabled = cfg.lock;
    el('lock').checked = cfg.lock; el('bpm').value = cfg.bpm; el('reps').value = cfg.reps; el('tol').value = state.tol;
    el('bpmv').textContent = cfg.bpm + ' bpm'; el('repsv').textContent = cfg.reps;
    const { pat, roots, lo, hi, width } = setup();
    el('go').disabled = el('hear').disabled = !roots.length;
    if (!roots.length) {
      el('phase').textContent = 'Doesn’t fit';
      el('sub').textContent = cfg.lock && hi - lo >= width ? `${keyName(cfg)} doesn’t fit inside ${noteName(lo, flats)}–${noteName(hi, flats)}. Untick “Only use this exact key”.` : `This drill spans ${width} half steps and your range here is ${hi - lo}. Try a narrower drill or widen your range.`;
      fitCanvas(el('roll'));
      return;
    }
    const a = Math.min(...roots) + pat.span[0], b = Math.max(...roots) + pat.span[1];
    el('phase').textContent = 'Ready';
    el('sub').textContent = `Sing on “${d.sound}” · ${noteName(a, flats)}–${noteName(b, flats)}`;
    draw(pat, roots[0], -1, [], false);
  }

  function draw(pat, root, t, trace, singing) {
    const { g, w, h } = fitCanvas(el('roll'));
    const offs = [...pat.span, ...pat.back.map((n) => n.off)];
    let lo = root + Math.min(...offs) - 3, hi = root + Math.max(...offs) + 3;
    if (hi - lo < 12) { const pad = (12 - (hi - lo)) / 2; lo -= pad; hi += pad; }
    const x0 = 40, X = (s) => x0 + (s / pat.length) * (w - x0 - 12), Y = (m) => h - 8 - ((m - lo) / (hi - lo)) * (h - 16);
    drawLanes(g, w, lo, hi, Y, usesFlats(cfg));
    const th = Math.max(6, Math.min(18, Math.abs(Y(0) - Y(1)) * (state.tol / 50)));
    const bar = (n, col) => {
      g.strokeStyle = col; g.lineWidth = th; g.lineCap = 'round';
      g.beginPath(); g.moveTo(X(n.t) + th / 2, Y(root + n.off)); g.lineTo(Math.max(X(n.t) + th / 2 + 0.5, X(n.t + n.dur) - th / 2 - 2), Y(root + (n.to ?? n.off))); g.stroke();
    };
    pat.back.forEach((n) => bar(n, 'rgba(29,26,27,.16)'));
    pat.notes.forEach((n) => bar(n, t >= n.t && t < n.t + n.dur ? (singing ? C.sage : C.rose) : singing ? C.sageSoft : C.roseSoft));
    drawTrace(g, trace.map((p) => (p.m ? { x: X(p.t), y: Y(Math.max(lo, Math.min(hi, p.m))), m: p.m } : null)), C.ink);
    if (t >= 0) { g.fillStyle = C.ink; g.fillRect(X(Math.min(t, pat.length)), 0, 1.5, h); }
  }

  function schedule(v, pat, root, at, { lead = true, vol = 0.22 } = {}) {
    if (lead) pat.notes.forEach((n) => v.tone(root + n.off, at + n.t, n.dur * 0.95, { vol, to: n.to === null ? null : root + n.to, sustain: n.dur > 2 }));
    pat.back.forEach((n) => {
      if (d.chords) v.chord([0, 2, 4].map((k) => root + degree(n.deg + k, pat.scale)), at + n.t, n.dur, 0.09);
      else v.tone(root + n.off, at + n.t, n.dur * 0.95, { vol: 0.14, sustain: true });
    });
  }

  function setRunning(on) {
    el('go').textContent = on ? 'Stop' : 'Start';
    el('hear').hidden = on; el('skip').hidden = !on || run?.preview;
    $$('.settings input, .settings select', stage).forEach((i) => (i.disabled = on));
    if (!on) el('dir').disabled = cfg.lock;
  }

  function startRound(i) {
    const c = audioCtx();
    run.voice?.stop();
    const v = (run.voice = createVoice());
    const { pat, roots } = run;
    const root = roots[i];
    const t0 = c.currentTime + 0.1;
    const beat = Math.max(0.4, Math.min(0.8, 60 / cfg.bpm));
    v.chord([0, 2, 4].map((k) => root + degree(k, SCALES[cfg.mode]) - (root > 55 ? 12 : 0)), t0, 0.7, 0.08);
    const listenAt = t0 + 0.9;
    schedule(v, pat, root, listenAt);
    const singAt = listenAt + pat.length + beat * 2 + 0.2;
    if (!run.preview) {
      v.click(singAt - beat * 2); v.click(singAt - beat, true);
      schedule(v, pat, root, singAt, { lead: cfg.guide, vol: 0.1 });
    }
    Object.assign(run, { i, root, listenAt, singAt, trace: [], frames: [] });
  }

  async function start(preview) {
    if (starting) return;
    starting = true;
    audioCtx();
    let useMic = false;
    if (!preview && cfg.mic) useMic = await mic.on();
    starting = false;
    if (!alive) return;
    const { pat, roots } = setup();
    run = { pat, roots, preview, useMic, all: [], rounds: [], began: performance.now() };
    el('result').innerHTML = '';
    setRunning(true);
    startRound(0);
    loop();
  }

  listen((f) => {
    if (!run || run.preview || !run.useMic) return;
    const t = audioCtx().currentTime - run.singAt - 0.06;
    if (t < 0 || t > run.pat.length) return;
    run.trace.push({ t, m: f.midi });
    const tg = targetAt(run.pat.notes, t);
    if (!tg) return;
    const target = run.root + tg.off;
    const cents = f.midi ? (f.midi - target) * 100 : null;
    if (tg.into >= Math.min(0.15, tg.note.dur * 0.3)) run.frames.push(cents);
    el('live').textContent = f.midi ? noteName(f.midi, usesFlats(cfg)) : '–';
    el('live').className = 'big ' + (cents !== null && Math.abs(cents) <= state.tol ? 'good' : '');
  });

  function endRound(skipped) {
    if (!skipped) { run.rounds.push(scoreFrames(run.frames, state.tol)); run.all.push(...run.frames); }
    if (run.i + 1 < run.roots.length) startRound(run.i + 1); else finish();
  }

  function loop() {
    if (!run) return;
    const now = audioCtx().currentTime, { pat, root } = run;
    const round = run.preview ? 'Preview' : `Round ${run.i + 1} of ${run.roots.length} · ${keyName({ pc: root % 12, mode: cfg.mode })}`;
    if (now < run.listenAt) { el('phase').textContent = 'Get ready'; draw(pat, root, -1, [], false); }
    else if (now < run.listenAt + pat.length) { el('phase').textContent = 'Listen'; draw(pat, root, now - run.listenAt, [], false); }
    else if (run.preview) { stop(); return; }
    else if (now < run.singAt) { el('phase').textContent = 'Your turn…'; draw(pat, root, -1, [], true); }
    else if (now < run.singAt + pat.length + 0.1) { el('phase').textContent = 'Sing'; draw(pat, root, now - run.singAt, run.trace, true); }
    else { el('live').textContent = ''; endRound(false); if (!run) return; }
    el('sub').textContent = round;
    raf = requestAnimationFrame(loop);
  }

  function halt() { cancelAnimationFrame(raf); run?.voice?.stop(); run = null; mic.off(); }
  function stop() { halt(); el('live').textContent = ''; setRunning(false); sync(); }

  function finish() {
    const r = run;
    if (!r.preview && audioCtx().currentTime - r.singAt > r.pat.length / 2 && r.rounds.length <= r.i) { r.rounds.push(scoreFrames(r.frames, state.tol)); r.all.push(...r.frames); }
    if (r.preview || !r.rounds.length) return stop();
    const res = scoreFrames(r.all, state.tol);
    const scored = r.useMic && d.scored !== false;
    const prev = best(d.id);
    addLog('drill', d.id, (performance.now() - r.began) / 1000, scored && res.voiced > 0.1 ? res.score : null);
    complete(d);
    stop();
    el('phase').textContent = 'Done';
    el('sub').textContent = `${r.rounds.length} round${r.rounds.length === 1 ? '' : 's'} completed`;
    el('go').textContent = 'Go again';
    el('result').innerHTML = `<div class="result">
      ${scored ? `<div class="score">${res.score}%</div><div><p><strong>${res.score > (prev ?? 101) ? 'New personal best. ' : ''}${feedback(res, state.tol)}</strong></p>
        <p class="muted">Rounds: ${r.rounds.map((x) => x.score + '%').join(' · ')}</p></div>`
        : `<div><p><strong>Nice work.</strong> ${d.scored === false ? 'This one is about ease, so it isn’t scored.' : 'Turn on the microphone next time to see a pitch score.'}</p></div>`}
      </div>${plan ? `<div class="row">${nextLink()}</div>` : ''}`;
  }

  el('go').onclick = () => (run ? finish() : start(false));
  el('hear').onclick = () => start(true);
  el('skip').onclick = () => run && endRound(true);
  const bind = (id, fn) => { const e = el(id); if (e) e.addEventListener(e.type === 'range' ? 'input' : 'change', () => { fn(e); el('result').innerHTML = ''; el('go').textContent = 'Start'; sync(); }); };
  bind('song', (e) => { cfg.song = e.value; const s = song(e.value); if (s) { cfg.pc = s.pkey.pc; cfg.mode = s.pkey.mode; } });
  bind('pc', (e) => { cfg.pc = +e.value; cfg.song = ''; });
  bind('mode', (e) => { cfg.mode = e.value; cfg.song = ''; });
  bind('dir', (e) => (cfg.dir = e.value));
  bind('bpm', (e) => (cfg.bpm = +e.value));
  bind('reps', (e) => (cfg.reps = +e.value));
  bind('tol', (e) => { state.tol = +e.value; save(); });
  for (const k of ['lock', 'guide', 'mic', 'full']) bind(k, (e) => (cfg[k] = e.checked));
  const onResize = () => { if (!run) { const s = setup(); if (s.roots.length) draw(s.pat, s.roots[0], -1, [], false); } };
  addEventListener('resize', onResize);
  onLeave(() => { alive = false; halt(); removeEventListener('resize', onResize); });
  sync();
}

function breathDrill(stage, d, plan) {
  stage.innerHTML = `<section class="card stage center">
    <div class="phase" id="phase">Ready</div>
    <div class="bloom" id="bloom"><span id="count">${d.secs}</span></div>
    <p class="muted" id="sub">Breathe in for 4 seconds, then exhale on “sss” for ${d.secs}.</p>
    <div class="row center"><label class="inline">Goal<select id="goal">${[10, 15, 20, 30].map((s) => `<option ${s === d.secs ? 'selected' : ''}>${s}</option>`).join('')}</select> seconds</label>
    <button class="btn primary" id="go">Start</button></div><div id="result" aria-live="polite"></div></section>`;
  const el = (s) => $('#' + s, stage);
  const mic = viewMic('drill');
  let timer = 0, st = null, alive = true, busy = false;
  listen((f) => { if (st?.phase === 'out') st.levels.push(f.level); });

  function end(early) {
    clearInterval(timer); mic.off();
    const s = st; st = null;
    el('go').textContent = 'Go again'; el('goal').disabled = false;
    el('bloom').style.transform = '';
    const held = s.phase === 'out' ? (performance.now() - s.t) / 1000 : 0;
    if (held < 2) { el('phase').textContent = 'Ready'; el('count').textContent = el('goal').value; el('sub').textContent = 'Stopped. Start again when you’re ready.'; return; }
    addLog('drill', d.id, held + 4);
    complete(d);
    const heard = s.levels.filter((l) => l > 0.004);
    let msg = early ? `You held it for ${Math.round(held)} seconds. Build up a little at a time.` : `You made it through all ${s.goal} seconds.`;
    if (heard.length > 30) {
      const mean = heard.reduce((a, b) => a + b, 0) / heard.length;
      const cv = Math.sqrt(heard.reduce((a, b) => a + (b - mean) ** 2, 0) / heard.length) / mean;
      msg += cv < 0.45 ? ' Your airflow sounded even.' : ' Your airflow rose and fell. Try for one steady level.';
    }
    el('phase').textContent = 'Done'; el('count').textContent = Math.round(held); el('sub').textContent = msg;
    el('result').innerHTML = plan ? `<div class="row center">${nextLink()}</div>` : '';
  }

  el('goal').onchange = () => (el('count').textContent = el('goal').value);
  el('go').onclick = async () => {
    if (st) return end(true);
    if (busy) return;
    busy = true; await mic.on(); busy = false;
    if (!alive) return;
    st = { phase: 'in', t: performance.now(), goal: +el('goal').value, levels: [] };
    el('go').textContent = 'Stop'; el('goal').disabled = true; el('result').innerHTML = '';
    timer = setInterval(() => {
      const e = (performance.now() - st.t) / 1000;
      if (st.phase === 'in') {
        el('phase').textContent = 'Breathe in'; el('sub').textContent = 'Let your ribs widen.';
        el('count').textContent = Math.ceil(4 - e); el('bloom').style.transform = `scale(${0.7 + 0.3 * (e / 4)})`;
        if (e >= 4) { st.phase = 'out'; st.t = performance.now(); }
      } else {
        el('phase').textContent = 'Sssss…'; el('sub').textContent = 'Slow and even.';
        el('count').textContent = Math.max(0, Math.ceil(st.goal - e)); el('bloom').style.transform = `scale(${1 - 0.3 * (e / st.goal)})`;
        if (e >= st.goal) end(false);
      }
    }, 100);
  };
  onLeave(() => { alive = false; clearInterval(timer); });
}
