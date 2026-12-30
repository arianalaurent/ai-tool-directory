import { SONGS, DRILLS, FOCUSES, drillById } from './data.js';
import { noteName, keyName, shiftLabel, pcName, usesFlats, fmtTime, fmtTimeFine, degree, SCALES, inScale, RANGE_LOW, RANGE_HIGH } from './music.js';
import { player, playChord, playKey } from './audio.js';
import { state, save, songState, idb, addLog, markDone, today } from './store.js';
import { song, allSongs, STATUS, sessionPlan } from './model.js';
import { recorder, takeList } from './takes.js';
import { $, $$, esc, toast, onLeave, rangeBar, noteOptions, fitCanvas, C, viewMic, listen, tunerHTML, bindTuner, confirmDialog } from './ui.js';

const span = (lo, hi, f) => `${noteName(lo, f)}–${noteName(hi, f)}`;
let filter = 'all';

export function songsView(root) {
  root.innerHTML = `<header class="head"><h1>songs</h1><p>All twelve tracks from <em>petal</em>, fitted to ${span(state.zone.lo, state.zone.hi)}.</p></header>
  <div class="chips" id="filters"></div><div class="grid songs" id="list"></div>
  <p class="muted small foot">Keys and ranges come from Musicnotes sheet music and tempos from Hooktheory. Ranges marked “est.” are automatic estimates from onkey.fm. You can edit any song’s key and range.</p>`;
  let have = new Set();
  const F = { all: ['All', () => true], orig: ['Fits in original key', (s) => s.fit.fits && s.fit.shift === 0], learning: ['In progress', (s) => s.status === 'learning' || s.status === 'close'], ready: ['Ready', (s) => s.status === 'ready'], audio: ['With my audio', (s) => have.has(s.id)] };
  const draw = () => {
    $('#filters', root).innerHTML = Object.entries(F).map(([k, [n]]) => `<button class="chip ${k === filter ? 'on' : ''}" data-f="${k}">${n}</button>`).join('');
    const list = allSongs().map((s, i) => ({ ...s, n: i + 1 })).filter(F[filter][1]);
    $('#list', root).innerHTML = list.length ? list.map((s) => `<a class="card link song" href="#/song/${s.id}">
      <div class="row between"><span class="num">${String(s.n).padStart(2, '0')}</span><span class="muted small">${s.len}</span></div>
      <h3>${esc(s.title)}</h3>
      <p class="muted">${keyName(s.pkey)} · ${span(s.lo + s.shift, s.hi + s.shift, s.flats)}${s.est && !s.edited ? ' <span class="small">(est.)</span>' : ''}</p>
      ${rangeBar(s.lo + s.shift, s.hi + s.shift, state.zone)}
      <div class="meta"><span class="tag ${s.fits ? (s.shift ? '' : 'good') : 'warn'}">${s.fits ? shiftLabel(s.shift) : 'Outside your zone'}</span>
      ${s.status !== 'new' ? `<span class="tag">${STATUS[s.status]}</span>` : ''}${have.has(s.id) ? '<span class="tag">♪ Audio</span>' : ''}</div></a>`).join('') : '<p class="empty">No songs match this filter yet.</p>';
  };
  $('#filters', root).onclick = (e) => { const f = e.target.dataset.f; if (f) { filter = f; draw(); } };
  draw();
  idb.keys('audio').then((k) => { have = new Set(k); if (root.contains($('#list', root))) draw(); }).catch(() => {});
}

export function songView(root, id, q) {
  if (!song(id)) { root.innerHTML = `<header class="head"><h1>song not found</h1><p><a href="#/songs">See all songs</a></p></header>`; return; }
  const st = songState(id);
  state.lastSong = id; save();
  const plan = q.get('plan') === '1';
  const idx = SONGS.findIndex((s) => s.id === id);
  let s = song(id);
  let loop = null, loopOn = false, loaded = false, alive = true, practiced = 0, lastTick = 0;

  root.innerHTML = `
  <div class="row between"><a class="back" href="${plan ? '#/' : '#/songs'}">← ${plan ? 'Today’s session' : 'All songs'}</a>
  <div class="row"><a class="btn small ghost" href="#/song/${SONGS[(idx + 11) % 12].id}" aria-label="Previous song">← Prev</a><a class="btn small ghost" href="#/song/${SONGS[(idx + 1) % 12].id}" aria-label="Next song">Next →</a></div></div>
  <header class="head"><h1>${esc(s.title)}</h1><p>${s.focus}</p></header>
  <div class="split">
    <div class="stack">
      <section class="card" id="keycard"></section>
      <section class="card"><h2>practice track</h2><div id="track"></div></section>
      <section class="card"><h2>record</h2><p class="muted small" id="rechint"></p><div id="rec"></div><div id="list"></div></section>
    </div>
    <aside class="stack">
      <section class="card"><h2>progress</h2>
        <label>Where you are<select id="status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === s.status ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Study notes<textarea id="notes" rows="5" maxlength="4000" placeholder="Breath marks, tricky spots, vowel tweaks…">${esc(s.notes)}</textarea></label>
        <span class="muted small" id="saved" aria-live="polite"></span>
        ${plan || sessionPlan().song.id === id ? `<button class="btn primary block" id="done"></button>` : ''}
      </section>
      <section class="card"><h2>drills in this key</h2>
        <a class="btn primary block" href="#/drill/${s.drill}?song=${id}">${drillById(s.drill).name}</a>
        <label>Or pick another<select id="other"><option value="">Choose a drill…</option>${Object.entries(FOCUSES).map(([k, f]) => `<optgroup label="${f.name}">${DRILLS.filter((d) => d.focus === k && d.kind !== 'breath').map((d) => `<option value="${d.id}">${d.name}</option>`).join('')}</optgroup>`).join('')}</select></label>
      </section>
      <section class="card"><h2>your pitch</h2><div id="mon" hidden>${tunerHTML()}<p class="center small muted" id="inkey">&nbsp;</p></div><button class="btn block" id="monbtn">Show my pitch</button></section>
    </aside>
  </div>`;
  const el = (x) => $('#' + x, root);

  // ----- key card -----
  function tonic() {
    let m = s.lo + s.shift;
    while (((m % 12) + 12) % 12 !== s.pkey.pc) m++;
    return m > 64 ? m - 12 : m;
  }
  function applyAudio() { if (loaded) player.set({ tempo: s.tempo, semis: s.shift, loop: loopOn && loop ? loop : null }); }

  function drawKey() {
    s = song(id);
    const of = usesFlats(s.key);
    const oct = s.lo - 12 >= RANGE_LOW && s.hi - 12 <= RANGE_HIGH;
    el('keycard').innerHTML = `
      <div class="row between"><h2>your key</h2><span class="tag ${s.fits ? 'good' : 'warn'}">${s.fits ? 'Fits your range' : 'Reaches outside your range'}</span></div>
      <div class="keyrow">
        <button class="btn round" data-k="-1" aria-label="Lower key" ${s.shift <= -12 ? 'disabled' : ''}>−</button>
        <div class="keyname"><strong>${keyName(s.pkey)}</strong><span class="muted">${shiftLabel(s.shift)} · ${span(s.lo + s.shift, s.hi + s.shift, s.flats)}</span></div>
        <button class="btn round" data-k="1" aria-label="Raise key" ${s.shift >= 12 ? 'disabled' : ''}>+</button>
      </div>
      ${rangeBar(s.lo + s.shift, s.hi + s.shift, state.zone, s.shift ? [s.lo, s.hi] : null)}
      <div class="row between small muted"><span>${noteName(Math.min(RANGE_LOW, s.lo, s.lo + s.shift))}</span><span>Shaded: your range${s.shift ? ' · Outline: original' : ''}</span><span>${noteName(Math.max(RANGE_HIGH, s.hi, s.hi + s.shift))}</span></div>
      <div class="row wrap">
        <button class="btn small ${s.custom ? '' : 'on'}" data-set="fit">Suggested${s.fit.shift ? ` (${s.fit.shift > 0 ? '+' : '−'}${Math.abs(s.fit.shift)})` : ''}</button>
        ${s.fit.shift ? `<button class="btn small ${s.shift === 0 ? 'on' : ''}" data-set="0">Original</button>` : ''}
        ${oct && s.fit.shift !== -12 ? `<button class="btn small ${s.shift === -12 ? 'on' : ''}" data-set="-12">Octave down</button>` : ''}
        <button class="btn small ghost" data-hear="chord">▶ Hear key</button>
        <button class="btn small ghost" data-hear="lo">▶ Lowest</button><button class="btn small ghost" data-hear="hi">▶ Highest</button>
      </div>
      ${s.fit.fits ? '' : `<p class="small muted">This song is wider than today’s comfort zone, so the suggestion keeps the fewest notes outside it.</p>`}
      <p class="small muted">Original: ${keyName(s.key)}, ${span(s.lo, s.hi, of)}${s.edited ? ' (edited by you)' : s.est ? ' (estimated)' : ''} · about ${s.bpm} bpm${s.id === 'petal' ? ' in 6/8' : ''}${s.peak ? ` · highest note near ${s.peak}` : ''} · <a href="${s.sheet}" target="_blank" rel="noopener">Sheet music</a></p>
      <details id="edit"><summary>Edit original key and range</summary>
        <div class="four">
          <label>Key<select id="epc">${Array.from({ length: 12 }, (_, i) => `<option value="${i}" ${i === s.key.pc ? 'selected' : ''}>${pcName(i, usesFlats({ pc: i, mode: s.key.mode }))}</option>`).join('')}</select></label>
          <label>Scale<select id="emode"><option value="major" ${s.key.mode === 'major' ? 'selected' : ''}>Major</option><option value="minor" ${s.key.mode === 'minor' ? 'selected' : ''}>Minor</option></select></label>
          <label>Lowest<select id="elo">${noteOptions(s.lo, 36, 84, of)}</select></label>
          <label>Highest<select id="ehi">${noteOptions(s.hi, 36, 84, of)}</select></label>
        </div>
        <div class="row"><button class="btn small primary" data-edit="save">Save</button>${s.edited ? '<button class="btn small ghost" data-edit="reset">Restore defaults</button>' : ''}</div>
      </details>`;
    applyAudio();
  }
  function setShift(v) {
    if (v === null || v === s.fit.shift) delete st.shift; else st.shift = Math.max(-12, Math.min(12, v));
    save(); drawKey();
  }
  el('keycard').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const { k, set, hear, edit } = b.dataset;
    if (k) { setShift(s.shift + +k); ($(`[data-k="${k}"]:not(:disabled)`, root) || $('[data-k]:not(:disabled)', root))?.focus(); }
    if (set) setShift(set === 'fit' ? null : +set);
    if (hear === 'chord') playChord([0, 2, 4, 7].map((d) => tonic() + degree(d, SCALES[s.pkey.mode])));
    if (hear === 'lo') playKey(s.lo + s.shift);
    if (hear === 'hi') playKey(s.hi + s.shift);
    if (edit === 'save') {
      const lo = +el('elo').value, hi = +el('ehi').value;
      if (hi <= lo) return toast('The highest note needs to be above the lowest note.', 'error');
      Object.assign(st, { lo, hi, key: { pc: +el('epc').value, mode: el('emode').value } });
      delete st.shift; save(); drawKey(); toast('Song updated.');
    }
    if (edit === 'reset') { for (const x of ['lo', 'hi', 'key', 'shift']) delete st[x]; save(); drawKey(); }
  };

  // ----- track -----
  const picker = (label) => `<label class="btn ${label === 'Replace' ? 'small ghost' : 'primary'} file">${label}<input type="file" accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg,.flac" id="file"></label>`;
  function emptyTrack(msg = '') {
    loaded = false;
    el('rechint').textContent = 'Load a track above to record while it plays.';
    el('track').innerHTML = `<div class="drop" id="drop"><p>Add your own audio file of this song to loop sections, slow it down and hear it in your key.</p>
      ${msg ? `<p class="err">${esc(msg)}</p>` : ''}${picker('Choose audio file')}<p class="small muted">MP3, M4A or WAV. The file stays on this device. Streaming apps can’t be connected.</p></div>`;
  }

  async function open(blob, name, fresh) {
    el('track').innerHTML = '<p class="empty">Loading audio…</p>';
    player.unload(); loaded = false; loop = null; loopOn = false;
    try {
      if (!(await player.load(blob)) || !alive) return;
    } catch (e) { if (alive) emptyTrack(e.message); return; }
    loaded = true;
    if (fresh) {
      try { await idb.put('audio', { id, name, blob }); navigator.storage?.persist?.(); }
      catch { toast('The track is ready, but there isn’t room to keep it for next time.', 'error'); }
    }
    if (!alive) return;
    el('rechint').textContent = 'Recording starts the track from where you are. Wear headphones for a clean take.';
    drawTrack(name);
    applyAudio();
  }

  function drawTrack(name) {
    el('track').innerHTML = `
      <div class="row between"><span class="fname">${esc(name)}</span><div class="row">${picker('Replace')}<button class="btn small ghost" id="rm">Remove</button></div></div>
      <canvas id="wave" class="wave" tabindex="0" role="slider" aria-label="Track position" aria-valuemin="0" aria-valuemax="${Math.round(player.dur)}"></canvas>
      <div class="row between small muted"><span id="cur">0:00</span><span>Drag across the waveform to loop a section</span><span>${fmtTime(player.dur)}</span></div>
      <div class="row center"><button class="btn" id="rew" aria-label="Back 5 seconds">−5s</button><button class="btn primary play" id="pp">Play</button><button class="btn" id="fwd" aria-label="Forward 5 seconds">+5s</button></div>
      <div class="two">
        <label><span>Speed <output id="spv"></output></span><input type="range" id="speed" min="50" max="120" step="5" value="${Math.round(s.tempo * 100)}"></label>
        <label><span>Volume</span><input type="range" id="vol" min="0" max="100" value="${Math.round(player.volume * 100)}"></label>
      </div>
      <div class="loopbox">
        <div class="row wrap"><button class="btn small" id="seta">Set start</button><button class="btn small" id="setb">Set end</button><button class="btn small" id="loopt">Loop off</button><span id="loopl" class="small muted"></span></div>
        <form class="row" id="lform" hidden><input id="lname" maxlength="40" placeholder="Name this section, e.g. Chorus" aria-label="Section name"><button class="btn small">Save section</button></form>
        <div class="chips" id="loops"></div>
      </div>`;
    const sp = () => (el('spv').textContent = `${el('speed').value}% · ${Math.round((s.bpm * el('speed').value) / 100)} bpm`);
    sp();
    el('speed').oninput = () => { st.tempo = el('speed').value / 100; s.tempo = st.tempo; sp(); applyAudio(); };
    el('speed').onchange = save;
    el('vol').oninput = (e) => player.setVolume(e.target.value / 100);
    el('pp').onclick = () => (player.playing ? player.pause() : player.play());
    el('rew').onclick = () => player.seek(loopOn && player.pos - 5 < loop[0] ? loop[0] : player.pos - 5);
    el('fwd').onclick = () => player.seek(loopOn && player.pos + 5 >= loop[1] ? loop[0] : player.pos + 5);
    el('rm').onclick = async () => { if (await confirmDialog('Remove this audio file from the lab?', 'Remove')) { await idb.del('audio', id).catch(() => {}); player.unload(); emptyTrack(); } };
    el('seta').onclick = () => { const a = Math.min(player.pos, player.dur - 1); setLoop([Math.max(0, a), loop && loop[1] > a + 0.5 ? loop[1] : Math.min(player.dur, a + 10)], false); };
    el('setb').onclick = () => {
      const a = loop ? loop[0] : Math.max(0, player.pos - 10);
      if (player.pos < a + 0.5) return toast('Move past the loop start before setting the end.');
      setLoop([a, player.pos], true);
    };
    el('loopt').onclick = () => { if (!loop) setLoop([player.pos, Math.min(player.dur, player.pos + 10)], true); else { loopOn = !loopOn; syncLoop(); } };
    el('lform').onsubmit = (e) => {
      e.preventDefault();
      (st.loops ||= []).push({ name: el('lname').value.trim() || `Section ${st.loops.length + 1}`, a: loop[0], b: loop[1] });
      save(); el('lname').value = ''; drawLoops();
    };
    el('loops').onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.l) { const l = st.loops[+b.dataset.l]; setLoop([l.a, Math.min(l.b, player.dur)], true); }
      if (b.dataset.x) { st.loops.splice(+b.dataset.x, 1); save(); drawLoops(); }
    };
    bindWave();
    drawLoops(); syncLoop();
  }

  function setLoop(l, on) { loop = l; loopOn = on; syncLoop(); if (on) player.seek(l[0]); }
  function syncLoop() {
    applyAudio();
    if (loopOn && (player.pos < loop[0] || player.pos >= loop[1])) player.seek(loop[0]);
    el('loopt').textContent = loopOn ? 'Loop on' : 'Loop off';
    el('loopt').classList.toggle('on', loopOn);
    el('loopl').textContent = loop ? `${fmtTimeFine(loop[0])} – ${fmtTimeFine(loop[1])}` : '';
    el('lform').hidden = !loop;
    drawWave();
  }
  function drawLoops() {
    el('loops').innerHTML = (st.loops || []).map((l, i) => `<span class="chip split-chip"><button data-l="${i}">${esc(l.name)}</button><button data-x="${i}" aria-label="Delete ${esc(l.name)}">×</button></span>`).join('');
  }
  function drawWave() {
    const cv = el('wave'); if (!cv || !player.peaks) return;
    const { g, w, h } = fitCanvas(cv);
    const X = (t) => (t / player.dur) * w;
    if (loop) { g.fillStyle = loopOn ? C.roseSoft : 'rgba(29,26,27,.07)'; g.fillRect(X(loop[0]), 0, X(loop[1]) - X(loop[0]), h); }
    const n = Math.floor(w / 3), px = X(player.pos);
    for (let i = 0; i < n; i++) {
      const p = player.peaks[Math.floor((i / n) * player.peaks.length)], bh = Math.max(2, p * (h - 8));
      g.fillStyle = i * 3 < px ? C.rose : 'rgba(29,26,27,.35)';
      g.fillRect(i * 3, (h - bh) / 2, 2, bh);
    }
    g.fillStyle = C.ink; g.fillRect(px, 0, 2, h);
  }
  function bindWave() {
    const cv = el('wave');
    let from = null, drag = false;
    const at = (e) => { const r = cv.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * player.dur; };
    cv.onpointerdown = (e) => { from = at(e); drag = false; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = (e) => {
      if (from === null) return;
      const t = at(e), r = cv.getBoundingClientRect();
      if (Math.abs(t - from) / player.dur * r.width > 8) drag = true;
      if (drag) { loop = [Math.min(from, t), Math.max(from, t)]; drawWave(); }
    };
    cv.onpointerup = (e) => {
      if (from === null) return;
      const t = at(e);
      if (drag && Math.abs(t - from) >= 0.5) setLoop([Math.min(from, t), Math.max(from, t)], true);
      else { if (loopOn && (t < loop[0] || t >= loop[1])) { loopOn = false; syncLoop(); } player.seek(t); }
      from = null;
    };
    cv.onpointercancel = () => (from = null);
    cv.onkeydown = (e) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); el('rew').click(); }
      if (e.key === 'ArrowRight') { e.preventDefault(); el('fwd').click(); }
      if (e.key === ' ') { e.preventDefault(); el('pp').click(); }
    };
  }

  player.onchange = () => {
    const now = performance.now();
    if (lastTick) practiced += Math.min(1, (now - lastTick) / 1000);
    lastTick = player.playing ? now : 0;
    if (!el('pp')) return;
    el('pp').textContent = player.playing ? 'Pause' : 'Play';
    el('cur').textContent = fmtTime(player.pos);
    el('wave').setAttribute('aria-valuenow', Math.round(player.pos));
    drawWave();
    if (!player.playing && player.pos >= player.dur - 0.05 && rec.active()) rec.stop();
  };

  const pick = (f) => {
    if (!f) return;
    if (f.size > 150e6) return toast('That file is over 150 MB. Try a smaller one.', 'error');
    open(f, f.name, true);
  };
  el('track').addEventListener('change', (e) => e.target.id === 'file' && pick(e.target.files[0]));
  el('track').addEventListener('dragover', (e) => e.preventDefault());
  el('track').addEventListener('drop', (e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); });

  // ----- recording -----
  const list = takeList(el('list'), { songId: id });
  const rec = recorder(el('rec'), {
    getSong: () => ({ song: id, counted: loaded, note: loaded ? `${keyName(s.pkey)}${s.tempo !== 1 ? `, ${Math.round(s.tempo * 100)}% speed` : ''}` : '' }),
    onStart: () => { if (loaded) { if (loopOn) player.seek(loop[0]); player.play(); } },
    onStop: () => loaded && player.pause(),
    onSaved: () => list.reload(),
  });

  // ----- sidebar -----
  el('status').onchange = (e) => { st.status = e.target.value; save(); toast(`Marked as “${STATUS[st.status]}”.`); };
  el('notes').oninput = (e) => { st.notes = e.target.value; el('saved').textContent = save() ? 'Saved' : 'Could not save'; };
  el('other').onchange = (e) => e.target.value && (location.hash = `#/drill/${e.target.value}?song=${id}`);
  if (el('done')) {
    const paintDone = () => { const d = (state.done[today()] || []).includes('song'); el('done').textContent = d ? 'Done for today ✓' : 'Mark today’s practice done'; };
    el('done').onclick = () => { markDone('song'); paintDone(); if (plan) location.hash = '#/'; };
    paintDone();
  }
  const mic = viewMic('monitor');
  let mon = false;
  const tune = bindTuner(el('mon'), { flats: s.flats, tol: state.tol });
  listen((f) => {
    if (!mon) return;
    tune(f);
    if (f.midi) el('inkey').textContent = inScale(f.midi, s.pkey) ? `In ${keyName(s.pkey)}` : `Outside ${keyName(s.pkey)}`;
  });
  el('monbtn').onclick = async () => {
    if (mon) { mic.off(); mon = false; } else mon = await mic.on();
    el('mon').hidden = !mon; el('monbtn').textContent = mon ? 'Hide my pitch' : 'Show my pitch';
  };

  addEventListener('resize', drawWave);
  onLeave(() => {
    alive = false;
    removeEventListener('resize', drawWave);
    player.onchange = null; player.unload(); loaded = false;
    if (practiced >= 5) addLog('song', id, practiced);
  });

  drawKey();
  emptyTrack();
  idb.get('audio', id).then((a) => a && alive && !loaded && open(a.blob, a.name, false)).catch(() => {});
}
