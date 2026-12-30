import { RANGE_LOW, RANGE_HIGH } from './music.js';

const KEY = 'petal-lab-v1';
const defaults = () => ({
  zone: { lo: RANGE_LOW, hi: RANGE_HIGH },
  checks: [], // {date, lo, hi}
  tol: 40,
  songs: {}, // id -> {shift, lo, hi, key, status, notes, loops, tempo}
  log: [], // {date, at, kind, id, secs, score}
  journal: [], // {id, date, feel, text}
  done: {}, // date -> [stepId]
  lastSong: null,
});

function read() {
  try { return { ...defaults(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return defaults(); }
}

export const state = read();
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { return false; }
}

export function today(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const songState = (id) => (state.songs[id] ||= {});

export function addLog(kind, id, secs, score = null) {
  state.log.push({ date: today(), at: Date.now(), kind, id, secs: Math.round(secs), score });
  if (state.log.length > 2000) state.log.splice(0, state.log.length - 2000);
  save();
}

export function markDone(step) {
  const d = today();
  const list = (state.done[d] ||= []);
  if (!list.includes(step)) list.push(step);
  const days = Object.keys(state.done).sort();
  while (days.length > 60) delete state.done[days.shift()];
  save();
}

export function streak(dates, now = new Date()) {
  const set = new Set(dates);
  const d = new Date(now);
  if (!set.has(today(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (set.has(today(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

// ---------- IndexedDB for audio ----------
let dbp = null;
function db() {
  dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('petal-lab', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('takes', { keyPath: 'id' });
      r.result.createObjectStore('audio', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req.result);
    t.onerror = t.onabort = () => rej(t.error || new Error('Storage failed'));
  });
}
export const idb = {
  all: (s) => tx(s, 'readonly', (o) => o.getAll()),
  keys: (s) => tx(s, 'readonly', (o) => o.getAllKeys()),
  get: (s, id) => tx(s, 'readonly', (o) => o.get(id)),
  put: (s, v) => tx(s, 'readwrite', (o) => o.put(v)),
  del: (s, id) => tx(s, 'readwrite', (o) => o.delete(id)),
};
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
