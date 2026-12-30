import { SONGS, songById, drillById } from './data.js';
import { fmtTime, noteName } from './music.js';
import { startRecording } from './audio.js';
import { state, save, idb, uid, today, addLog } from './store.js';
import { $, $$, esc, toast, onLeave, listen, bindTuner, tunerHTML, confirmDialog, fitCanvas, drawLanes, drawTrace, C, fmtDate, fmtStamp } from './ui.js';

const MAX_SECS = 600;

// Record button + timer. onSaved receives the stored take.
export function recorder(el, { getSong, onStart, onStop, onSaved, label = 'Record a take' }) {
  el.innerHTML = `<div class="rec"><button class="btn recbtn"><i></i><span>${label}</span></button><span class="rectime" hidden>0:00</span><div class="rectuner" hidden>${tunerHTML()}</div></div>`;
  const btn = $('button', el), txt = $('span', btn), time = $('.rectime', el), tun = $('.rectuner', el);
  const tune = bindTuner(tun, { tol: state.tol });
  let rec = null, timer = 0, busy = false, alive = true, meta = null;
  listen((f) => rec && tune(f));

  async function stop() {
    if (!rec) return;
    const r = rec; rec = null; busy = true;
    clearInterval(timer);
    onStop?.();
    const out = await r.stop();
    busy = false;
    btn.classList.remove('on'); txt.textContent = label; time.hidden = tun.hidden = true;
    if (out.dur < 1 || !out.blob.size) { toast('That take was too short to keep.'); return; }
    const s = songById(meta.song);
    const take = { id: uid(), at: Date.now(), song: meta.song || '', name: s ? s.title : 'Free singing', note: meta.note || '', ...out };
    try { await idb.put('takes', take); }
    catch { toast('Your device is out of storage for takes. Download or delete a few and try again.', 'error'); return; }
    addLog('take', take.song, meta.song && meta.counted ? 0 : out.dur);
    toast('Take saved.');
    if (alive) onSaved?.(take);
  }

  btn.onclick = async () => {
    if (busy) return;
    if (rec) return stop();
    busy = true;
    try { rec = await startRecording(); }
    catch (e) { toast(e.message, 'error'); busy = false; return; }
    busy = false;
    if (!alive) { rec.stop(); rec = null; return; }
    meta = getSong();
    btn.classList.add('on'); txt.textContent = 'Stop and save'; time.hidden = tun.hidden = false; time.textContent = '0:00';
    timer = setInterval(() => { time.textContent = fmtTime(rec.elapsed()); if (rec.elapsed() > MAX_SECS) stop(); }, 250);
    onStart?.();
  };
  onLeave(() => { alive = false; stop(); });
  return { stop, active: () => !!rec };
}

const ext = (type) => (type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm');

// List of takes with playback, A/B comparison, rename, download, delete.
export function takeList(el, { songId = null, compare = true } = {}) {
  const audio = new Audio();
  const urls = new Map();
  let takes = [], only = songId, current = null, picked = [], alive = true;
  const url = (t) => { if (!urls.has(t.id)) urls.set(t.id, URL.createObjectURL(t.blob)); return urls.get(t.id); };

  function play(id, at = 0) {
    const t = takes.find((x) => x.id === id);
    if (!t) return;
    if (current !== id) { audio.src = url(t); current = id; }
    if (at) audio.currentTime = at < t.dur ? at : 0;
    audio.play().catch(() => toast('This take could not be played.', 'error'));
    paint();
  }
  function toggle(id) {
    if (current === id && !audio.paused) { audio.pause(); paint(); } else play(id);
  }
  audio.onended = audio.onpause = audio.onplay = () => alive && paint();

  function paint() {
    $$('[data-play]', el).forEach((b) => {
      const on = b.dataset.play === current && !audio.paused;
      b.textContent = (on ? '❚❚ ' : '▶ ') + (b.dataset.label || (on ? 'Pause' : 'Play'));
      b.classList.toggle('on', on);
    });
    const seek = $('#abseek', el);
    if (seek && picked.includes(current)) seek.value = audio.currentTime;
  }
  const tick = setInterval(() => !audio.paused && paint(), 250);

  async function load() {
    try { takes = (await idb.all('takes')).filter((t) => !only || t.song === only).sort((a, b) => b.at - a.at); }
    catch { el.innerHTML = '<p class="muted">Takes can’t be stored in this browser mode.</p>'; return; }
    picked = picked.filter((id) => takes.some((t) => t.id === id));
    if (alive) render();
  }

  function render() {
    if (!takes.length) { el.innerHTML = `<p class="empty">${only && !songId ? 'No takes for this song yet.' : 'No takes yet. Record one and it will show up here.'}</p>`; return; }
    const ab = picked.map((id) => takes.find((t) => t.id === id));
    el.innerHTML = `
      ${compare && ab.length === 2 ? `<div class="card compare"><h3>Comparing takes</h3>
        <div class="row">${ab.map((t, i) => `<button class="btn ab ab${i}" data-ab="${t.id}" data-play="${t.id}" data-label="${'AB'[i]} · ${esc(t.name)}">${'AB'[i]}</button>`).join('')}
        <button class="btn ghost" id="abclear">Clear</button></div>
        <input type="range" id="abseek" min="0" max="${Math.max(ab[0].dur, ab[1].dur)}" step="0.1" value="0" aria-label="Position in take">
        <canvas id="abcv" class="abcv" aria-label="Pitch of both takes"></canvas>
        <p class="muted small">Switch between A and B while playing to hear the same moment in each. The lines show your pitch.</p></div>`
        : compare && takes.length > 1 ? `<p class="muted small">${picked.length ? 'Pick one more take to compare.' : 'Tick two takes to compare them.'}</p>` : ''}
      <ul class="takes">${takes.map((t) => `<li data-id="${t.id}">
        ${compare && takes.length > 1 ? `<input type="checkbox" data-pick="${t.id}" ${picked.includes(t.id) ? 'checked' : ''} aria-label="Compare ${esc(t.name)}">` : ''}
        <button class="btn small" data-play="${t.id}">▶ Play</button>
        <div class="tinfo"><input class="tname" value="${esc(t.name)}" maxlength="60" aria-label="Take name"><span class="muted small">${fmtStamp(t.at)} · ${fmtTime(t.dur)}${t.note ? ' · ' + esc(t.note) : ''}</span></div>
        <a class="btn small ghost" href="${url(t)}" download="${esc(t.name.replace(/[^\w\- ]+/g, '').trim() || 'take')}-${today(new Date(t.at))}.${ext(t.blob.type)}">Save file</a>
        <button class="btn small ghost" data-del="${t.id}">Delete</button></li>`).join('')}</ul>`;
    if (ab.length === 2) drawAB(ab);
    paint();
  }

  function drawAB(ab) {
    const { g, w, h } = fitCanvas($('#abcv', el));
    const all = ab.flatMap((t) => t.trace.filter(Boolean)).sort((a, b) => a - b);
    if (!all.length) { g.fillStyle = C.mute; g.font = '13px system-ui'; g.fillText('No clear pitch was detected in these takes.', 12, h / 2); return; }
    const lo = Math.floor(all[Math.floor(all.length * 0.02)]) - 2, hi = Math.ceil(all[Math.floor(all.length * 0.98)]) + 2;
    const max = Math.max(ab[0].dur, ab[1].dur);
    const Y = (m) => h - 6 - ((Math.max(lo, Math.min(hi, m)) - lo) / (hi - lo)) * (h - 12);
    drawLanes(g, w, lo, hi, Y);
    ab.forEach((t, i) => drawTrace(g, t.trace.map((m, k) => (m ? { m, x: 40 + ((k / t.trace.length) * t.dur / max) * (w - 48), y: Y(m) } : null)), i ? C.sage : C.rose, 2));
  }

  el.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.ab) {
      if (current === b.dataset.ab && !audio.paused) return toggle(current);
      const at = picked.includes(current) && !audio.ended ? audio.currentTime : 0;
      return play(b.dataset.ab, at);
    }
    if (b.dataset.play) return toggle(b.dataset.play);
    if (b.id === 'abclear') { picked = []; return render(); }
    if (b.dataset.del) {
      if (!(await confirmDialog('Delete this take for good?'))) return;
      if (current === b.dataset.del) { audio.pause(); current = null; }
      await idb.del('takes', b.dataset.del);
      load();
    }
  };
  el.oninput = (e) => { if (e.target.id === 'abseek') { if (!picked.includes(current)) { audio.src = url(takes.find((t) => t.id === picked[0])); current = picked[0]; } audio.currentTime = +e.target.value; } };
  el.onchange = async (e) => {
    if (e.target.dataset.pick) {
      const id = e.target.dataset.pick;
      picked = e.target.checked ? [...picked, id].slice(-2) : picked.filter((x) => x !== id);
      render();
    } else if (e.target.classList.contains('tname')) {
      const t = takes.find((x) => x.id === e.target.closest('li').dataset.id);
      t.name = e.target.value.trim() || 'Untitled take';
      e.target.value = t.name;
      await idb.put('takes', t);
      const ab = $(`[data-ab="${t.id}"]`, el);
      if (ab) { ab.dataset.label = `${'AB'[picked.indexOf(t.id)]} · ${t.name}`; paint(); }
    }
  };
  onLeave(() => { alive = false; clearInterval(tick); audio.pause(); audio.removeAttribute('src'); urls.forEach((u) => URL.revokeObjectURL(u)); });
  load();
  return { reload: load, filter(id) { only = id; picked = []; audio.pause(); load(); } };
}

const FEELS = ['Tired', 'Tight', 'Okay', 'Good', 'Effortless'];

export function takesView(root, tab) {
  const journal = tab === 'journal';
  root.innerHTML = `<header class="head"><h1>${journal ? 'journal' : 'takes'}</h1><p>${journal ? 'How your voice feels and what you’ve practiced.' : 'Record yourself and hear how you’re changing. Takes stay on this device.'}</p></header>
  <nav class="chips"><a class="chip ${journal ? '' : 'on'}" href="#/takes">Takes</a><a class="chip ${journal ? 'on' : ''}" href="#/takes/journal">Journal</a></nav><div id="body"></div>`;
  const body = $('#body', root);
  if (journal) return journalView(body);
  body.innerHTML = `<section class="card"><label class="inline">What are you singing?<select id="rsong"><option value="">Free singing</option>${SONGS.map((s) => `<option value="${s.id}">${esc(s.title)}</option>`).join('')}</select></label><div id="rec"></div></section>
  <section class="group"><div class="row between"><h2>your takes</h2><select id="filter" aria-label="Filter takes"><option value="">All takes</option>${SONGS.map((s) => `<option value="${s.id}">${esc(s.title)}</option>`).join('')}</select></div><div id="list"></div></section>`;
  let list = takeList($('#list', body));
  recorder($('#rec', body), { getSong: () => ({ song: $('#rsong', body).value }), onSaved: () => list.reload() });
  $('#filter', body).onchange = (e) => list.filter(e.target.value);
}

function journalView(body) {
  const days = [];
  for (let i = 13; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); days.push(today(d)); }
  const mins = days.map((d) => state.log.filter((l) => l.date === d).reduce((a, l) => a + l.secs, 0) / 60);
  const top = Math.max(10, ...mins);
  const total = Math.round(mins.reduce((a, b) => a + b, 0));
  const scores = state.log.filter((l) => l.score != null).slice(-20);
  const avg = (a) => Math.round(a.reduce((x, l) => x + l.score, 0) / a.length);

  body.innerHTML = `
  <form class="card" id="jform">
    <fieldset><legend>How does your voice feel today?</legend><div class="chips">${FEELS.map((f, i) => `<label class="chip pick"><input type="radio" name="feel" value="${i}" ${i === 2 ? 'checked' : ''}><span>${f}</span></label>`).join('')}</div></fieldset>
    <label>Notes<textarea id="jtext" rows="3" maxlength="2000" placeholder="What clicked? What felt hard?"></textarea></label>
    <button class="btn primary">Save entry</button>
  </form>
  <section class="group grid two-col">
    <div class="card"><h3>Practice, last 14 days</h3><p class="muted">${total === 0 && mins.some(Boolean) ? 'Under a minute' : `${total} minute${total === 1 ? '' : 's'}`} in total</p>
      <div class="bars" role="img" aria-label="Minutes practiced per day">${mins.map((m, i) => `<div title="${fmtDate(days[i])}: ${Math.round(m)} min"><i style="height:${m ? Math.max(4, (m / top) * 100) : 0}%"></i></div>`).join('')}</div>
      <div class="row between small muted"><span>${fmtDate(days[0])}</span><span>Today</span></div></div>
    <div class="card"><h3>Pitch scores</h3>${scores.length ? `<p class="muted">Average ${avg(scores)}% over your last ${scores.length} drill${scores.length === 1 ? '' : 's'}</p>
      <div class="bars sage" role="img" aria-label="Recent pitch scores">${scores.map((l) => `<div title="${esc(drillById(l.id)?.name)}: ${l.score}%"><i style="height:${Math.max(3, l.score)}%"></i></div>`).join('')}</div>` : '<p class="empty">Finish a scored drill to see your progress here.</p>'}</div>
  </section>
  ${state.checks.length ? `<section class="group"><h2>range checks</h2><div class="card"><ul class="plain">${state.checks.slice(-7).reverse().map((c) => `<li><span>${fmtDate(c.date)}</span><strong>${noteName(c.lo)}–${noteName(c.hi)}</strong></li>`).join('')}</ul></div></section>` : ''}
  <section class="group"><h2>entries</h2><div id="entries"></div></section>
  <section class="group"><button class="btn ghost small" id="export">Export journal and progress</button></section>`;

  const draw = () => {
    $('#entries', body).innerHTML = state.journal.length ? [...state.journal].reverse().map((j) => `<article class="card entry"><div class="row between"><strong>${fmtDate(j.date)}</strong><span class="tag ${j.feel >= 3 ? 'good' : j.feel <= 1 ? 'warn' : ''}">${FEELS[j.feel]}</span></div>${j.text ? `<p>${esc(j.text)}</p>` : ''}<button class="btn small ghost" data-del="${j.id}">Delete</button></article>`).join('') : '<p class="empty">Your entries will appear here.</p>';
  };
  $('#jform', body).onsubmit = (e) => {
    e.preventDefault();
    const feel = +new FormData(e.target).get('feel');
    state.journal.push({ id: uid(), date: today(), feel, text: $('#jtext', body).value.trim() });
    save();
    $('#jtext', body).value = '';
    toast(feel <= 1 ? 'Saved. Go easy today: rest and water help.' : 'Entry saved.');
    draw();
  };
  $('#entries', body).onclick = async (e) => {
    const id = e.target.dataset.del;
    if (id && (await confirmDialog('Delete this journal entry?'))) { state.journal = state.journal.filter((j) => j.id !== id); save(); draw(); }
  };
  $('#export', body).onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    a.download = `vocal-lab-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  draw();
}
