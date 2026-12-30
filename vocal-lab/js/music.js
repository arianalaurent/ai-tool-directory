// Pure music theory and key-fitting helpers. Notes are MIDI numbers.
export const RANGE_LOW = 41; // F2
export const RANGE_HIGH = 74; // D5

const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const FLAT_MAJOR = new Set([1, 3, 5, 8, 10]);
const FLAT_MINOR = new Set([0, 2, 3, 5, 7, 10]);

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  pentatonic: [0, 2, 4, 7, 9],
  minorPentatonic: [0, 3, 5, 7, 10],
};

const mod = (n, m) => ((n % m) + m) % m;

export function parseNote(s) {
  const m = /^([A-G])([#b♯♭]?)(-?\d)$/.exec(s);
  if (!m) throw new Error('Bad note ' + s);
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]];
  const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] ? -1 : 0;
  return 12 * (Number(m[3]) + 1) + base + acc;
}

export function parseKey(s) {
  const [root, mode] = s.split(' ');
  return { pc: mod(parseNote(root + '4'), 12), mode };
}

export function usesFlats(key) {
  if (!key) return false;
  return (key.mode === 'minor' ? FLAT_MINOR : FLAT_MAJOR).has(key.pc);
}

export function pcName(pc, flats = false) {
  return (flats ? FLAT : SHARP)[mod(pc, 12)];
}

export function noteName(midi, flats = false) {
  const n = Math.round(midi);
  return pcName(n, flats) + (Math.floor(n / 12) - 1);
}

export function keyName(key) {
  return pcName(key.pc, usesFlats(key)) + ' ' + key.mode;
}

export function shiftKey(key, semis) {
  return { pc: mod(key.pc + semis, 12), mode: key.mode };
}

export const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const hzToMidi = (hz) => 69 + 12 * Math.log2(hz / 440);
export const isBlack = (m) => [1, 3, 6, 8, 10].includes(mod(m, 12));

// Semitone offset of a scale degree (0 = tonic, 7 = octave in a 7-note scale).
export function degree(deg, scale) {
  const len = scale.length;
  return scale[mod(deg, len)] + 12 * Math.floor(deg / len);
}

export function inScale(midi, key) {
  return SCALES[key.mode].includes(mod(Math.round(midi) - key.pc, 12));
}

export function shiftLabel(s) {
  if (s === 0) return 'Original key';
  if (s === -12) return 'One octave down';
  if (s === 12) return 'One octave up';
  const n = Math.abs(s);
  return `${s < 0 ? 'Down' : 'Up'} ${n} half step${n === 1 ? '' : 's'}`;
}

// Smallest transposition that puts [lo, hi] inside [zlo, zhi].
// If nothing fits, pick the shift with the least overflow.
export function fitShift(lo, hi, zlo, zhi, limit = 12) {
  let best = null;
  for (let d = 0; d <= limit; d++) {
    for (const s of d === 0 ? [0] : [-d, d]) {
      const over = Math.max(0, zlo - (lo + s)) + Math.max(0, hi + s - zhi);
      if (over === 0) return { shift: s, fits: true, over: 0 };
      if (!best || over < best.over) best = { shift: s, fits: false, over };
    }
  }
  return best;
}

// Choose tonic roots for a drill so every note stays inside [lo, hi].
// span = [minOffset, maxOffset] relative to the tonic.
// lockPc: only use roots of this pitch class (null = any).
export function drillRoots({ lo, hi, span, pc, lock = false, dir = 'up', reps = 6, start = null }) {
  const minRoot = lo - span[0];
  const maxRoot = hi - span[1];
  if (minRoot > maxRoot) return [];
  const anchor = start ?? Math.round((minRoot + maxRoot) / 2);
  const clamp = (r) => Math.max(minRoot, Math.min(maxRoot, r));

  if (lock) {
    const roots = [];
    for (let r = minRoot; r <= maxRoot; r++) if (mod(r, 12) === pc) roots.push(r);
    if (!roots.length) return [];
    roots.sort((a, b) => Math.abs(a - anchor) - Math.abs(b - anchor));
    return Array(reps).fill(roots[0]);
  }

  // Begin on the key's tonic nearest the anchor when one is available.
  let first = clamp(anchor);
  for (let d = 0; d <= 6; d++) {
    const c = [first - d, first + d].find((r) => r >= minRoot && r <= maxRoot && mod(r, 12) === pc);
    if (c !== undefined) { first = c; break; }
  }
  if (dir === 'hold') return Array(reps).fill(first);
  let step = dir === 'down' ? -1 : 1;
  if (dir === 'up' && first + reps - 1 > maxRoot) first = clamp(maxRoot - (reps - 1));
  if (dir === 'down' && first - (reps - 1) < minRoot) first = clamp(minRoot + (reps - 1));
  const out = [];
  let r = first;
  for (let i = 0; i < reps; i++) {
    out.push(r);
    if (minRoot === maxRoot) continue;
    if (r + step > maxRoot || r + step < minRoot) step = -step;
    r += step;
  }
  return out;
}

export function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtTimeFine(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const t = Math.round(sec * 10) / 10;
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`;
}
