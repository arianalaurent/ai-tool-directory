import { FOCUSES } from './data.js';
import { noteName, keyName, shiftLabel } from './music.js';
import { state, save, today, streak } from './store.js';
import { sessionPlan, allSongs } from './model.js';
import { $, $$, esc, runCleanups, rangeBar } from './ui.js';
import { voiceView } from './voice.js';
import { drillsView, drillView } from './drills.js';
import { songsView, songView } from './songs.js';
import { takesView } from './takes.js';

function bloom(done, total) {
  let p = '';
  for (let i = 0; i < total; i++) p += `<ellipse cx="60" cy="30" rx="13" ry="24" transform="rotate(${(360 / total) * i} 60 60)" class="${i < done ? 'on' : ''}"/>`;
  return `<svg class="flower" viewBox="0 0 120 120" role="img" aria-label="${done} of ${total} steps done">${p}<circle cx="60" cy="60" r="17"/><text x="60" y="65" text-anchor="middle">${done}/${total}</text></svg>`;
}

function todayView(root) {
  const { steps, song } = sessionPlan();
  const d = today();
  const done = state.done[d] || [];
  const count = steps.filter((s) => done.includes(s.id)).length;
  const next = steps.find((s) => !done.includes(s.id));
  const href = (s) => (s.song ? `#/song/${s.song.id}?plan=1` : `#/drill/${s.drill.id}?plan=1`);
  const checked = state.checks.some((c) => c.date === d);
  const days = streak([...state.log.map((l) => l.date), ...state.checks.map((c) => c.date)]);
  const mins = Math.round(state.log.filter((l) => l.date === d).reduce((a, l) => a + l.secs, 0) / 60);
  const ready = allSongs().filter((s) => s.status === 'ready').length;
  const last = state.journal[state.journal.length - 1];

  root.innerHTML = `
  <section class="hero">
    <div><p class="eyebrow">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      <h1>${count === steps.length ? 'in full bloom' : count ? 'keep blooming' : 'today’s session'}</h1>
      <p>${count === steps.length ? 'Every step is done. Rest your voice and drink some water.' : `A little of everything, built around <em>${esc(song.title)}</em> in ${keyName(song.pkey)}.`}</p>
      <div class="row wrap">${next ? `<a class="btn primary" href="${href(next)}">${count ? 'Continue' : 'Start session'}</a>` : '<a class="btn primary" href="#/takes/journal">Write in your journal</a>'}
      ${checked ? '' : '<a class="btn" href="#/voice">Check my range</a>'}</div></div>
    ${bloom(count, steps.length)}
  </section>
  ${last && last.date === d && last.feel <= 1 ? '<p class="notice">You noted that your voice feels strained today. Keep things short and gentle, or take the day off.</p>' : ''}
  <div class="split">
    <ol class="steps">${steps.map((s, i) => {
      const on = done.includes(s.id);
      const label = s.song ? 'Song study' : s.id === 'cooldown' ? 'Cool-down' : FOCUSES[s.focus].name;
      return `<li class="${on ? 'done' : ''}"><button class="tick" data-step="${s.id}" aria-pressed="${on}" aria-label="Mark ${label} ${on ? 'not done' : 'done'}">${on ? '✓' : i + 1}</button>
      <a href="${href(s)}"><span class="eyebrow">${label}</span><strong>${s.song ? esc(s.song.title) : s.drill.name}</strong>
      <span class="muted small">${s.song ? `${keyName(s.song.pkey)} · ${shiftLabel(s.song.shift)}` : `Sing on “${s.drill.sound}”`}</span></a></li>`;
    }).join('')}</ol>
    <aside class="stack">
      <a class="card link" href="#/voice"><span class="eyebrow">${checked ? 'Today’s comfort zone' : 'Comfort zone'}</span><div class="zonebig">${noteName(state.zone.lo)} – ${noteName(state.zone.hi)}</div>${rangeBar(state.zone.lo, state.zone.hi, { lo: 41, hi: 74 })}<span class="small muted">${checked ? 'Checked today' : 'Tap to check today’s range'}</span></a>
      <div class="stats"><div class="card"><strong>${days}</strong><span>day streak</span></div><div class="card"><strong>${mins}</strong><span>min today</span></div><div class="card"><strong>${ready}/12</strong><span>songs ready</span></div></div>
      <div class="card soft"><h3>Before you sing</h3><p class="muted small">Use wired headphones, sip some water, and stop any exercise that hurts or makes you hoarse.</p></div>
    </aside>
  </div>`;
  $('.steps', root).onclick = (e) => {
    const id = e.target.closest('[data-step]')?.dataset.step;
    if (!id) return;
    const l = (state.done[d] ||= []);
    state.done[d] = l.includes(id) ? l.filter((x) => x !== id) : [...l, id];
    save(); todayView(root);
  };
}

const routes = { '': todayView, voice: voiceView, drills: drillsView, drill: drillView, songs: songsView, song: songView, takes: takesView };
const navFor = { drill: 'drills', song: 'songs' };

function render() {
  runCleanups();
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const [name, arg] = path.split('/');
  const view = Object.hasOwn(routes, name) ? routes[name] : todayView;
  const old = $('#main');
  const main = old.cloneNode(false);
  old.replaceWith(main);
  view(main, arg, new URLSearchParams(qs || ''));
  const nav = view === todayView ? '' : navFor[name] || name;
  $$('#nav a').forEach((a) => { const on = a.dataset.r === nav; a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  const h = $('h1', main)?.textContent;
  document.title = h && nav ? `${h} · petal vocal lab` : 'petal vocal lab';
  scrollTo(0, 0);
}
addEventListener('hashchange', render);
render();
