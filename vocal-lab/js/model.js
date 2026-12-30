import { SONGS, DRILLS, songById, drillById } from './data.js';
import { fitShift, shiftKey, usesFlats } from './music.js';
import { state, today, save } from './store.js';

export function song(id) {
  const base = songById(id);
  if (!base) return null;
  const st = state.songs[id] || {};
  const lo = st.lo ?? base.lo, hi = st.hi ?? base.hi, key = st.key ?? base.key;
  const fit = fitShift(lo, hi, state.zone.lo, state.zone.hi);
  const shift = st.shift ?? fit.shift;
  const pkey = shiftKey(key, shift);
  return {
    ...base, lo, hi, key, fit, shift, pkey, flats: usesFlats(pkey),
    edited: st.lo !== undefined || st.hi !== undefined || st.key !== undefined,
    custom: st.shift !== undefined && st.shift !== fit.shift,
    status: st.status || 'new', notes: st.notes || '', loops: st.loops || [], tempo: st.tempo ?? 1,
    fits: lo + shift >= state.zone.lo && hi + shift <= state.zone.hi,
  };
}
export const allSongs = () => SONGS.map((s) => song(s.id));

export const STATUS = { new: 'Not started', learning: 'Learning', close: 'Almost there', ready: 'Ready to perform' };

export function dayIndex(d = today()) {
  return Math.floor(Date.parse(d + 'T00:00Z') / 86400000);
}

// Today's session covers every focus area and rotates through drills by day.
export function sessionPlan(d = today()) {
  const i = dayIndex(d);
  const pick = (f) => { const l = DRILLS.filter((x) => x.focus === f && x.id !== 'cooldown'); return l[i % l.length]; };
  const songs = allSongs();
  const active = songs.filter((s) => s.status === 'learning' || s.status === 'close');
  const pool = active.length ? active : songs.filter((s) => s.status !== 'ready');
  const list = pool.length ? pool : songs;
  let s = state.plan?.d === d ? song(state.plan.id) : null;
  if (!s) { s = list[i % list.length]; state.plan = { d, id: s.id }; save(); }
  const steps = ['warmup', 'style', 'pitch', 'runs', 'harmony', 'range'].map((f) => ({ id: f, focus: f, drill: pick(f) }));
  steps.push({ id: 'song', focus: 'song', song: s });
  steps.push({ id: 'cooldown', focus: 'cooldown', drill: drillById('cooldown') });
  return { steps, song: s };
}
