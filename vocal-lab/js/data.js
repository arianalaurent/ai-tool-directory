import { parseNote, parseKey, SCALES, degree } from './music.js';

// Ranges: Musicnotes sheet music, or onkey.fm automatic estimates (est: true).
// Keys: Musicnotes, corrected where the sheet says the recording is a half step lower.
// Tempos: Hooktheory transcriptions.
const S = (id, title, len, key, bpm, lo, hi, mn, focus, drill, est = false, peak = null) => ({
  id, title, len, key: parseKey(key), bpm, lo: parseNote(lo), hi: parseNote(hi),
  sheet: `https://www.musicnotes.com/sheetmusic/ariana-grande/${id}/${mn}`,
  focus, drill, est, peak,
});

export const SONGS = [
  S('kiss-me', 'kiss me', '3:39', 'C major', 100, 'A3', 'D5', 'MN0313834', 'The melody climbs all the way to D5. Practice moving up to that top note with a light, easy sound.', 'siren'),
  S('hate-that-i-made-you-love-me', 'hate that i made you love me', '3:17', 'Bb minor', 96, 'F3', 'Db5', 'MN0310200', 'The lowest note on the album is here. Let the low phrases stay relaxed and close to speaking.', 'low'),
  S('petal', 'petal', '3:04', 'C minor', 67, 'G3', 'F5', 'MN0313466', 'A slow 6/8 sway with airy vocals over heavy drums. Plan your breaths so long phrases stay steady.', 'float', false, '0:58'),
  S('stay', 'stay', '2:28', 'F major', 80, 'C4', 'E5', 'MN0313603', 'The fullest, most open singing on the album. Grow from soft to full without pushing.', 'swell'),
  S('oh-well', 'oh well', '3:16', 'E major', 139, 'G#3', 'B4', 'MN0313837', 'Quick, bouncy rhythm under layered harmonies. Lock in the rhythm first, then add a harmony line.', 'third', true, '0:29'),
  S('big-feelings', 'big feelings', '2:53', 'Eb minor', 73, 'F#3', 'Eb5', 'MN0313838', 'A slow, crooning groove across a wide range. Keep the repeated hook even and unhurried.', 'arpeggio'),
  S('freak', 'freak', '3:19', 'C major', 102, 'G#3', 'D5', 'MN0313833', 'The high point arrives early. Warm up to the top note before your first full run-through.', 'mix', true, '0:37'),
  S('warning-signs-interlude', 'warning signs (interlude)', '1:17', 'F minor', 111, 'G3', 'C5', 'MN0313844', 'A short interlude that works well for one-take practice. Record it whole and compare takes.', 'hold', true, '1:09'),
  S('like-i-do', 'like i do', '2:47', 'F minor', 131, 'Bb3', 'Eb5', 'MN0313709', 'Sultry singing over a sparse beat. There is little to hide behind, so aim for clean pitch and crisp rhythm.', 'intervals'),
  S('never-get-over-me', 'never get over me', '3:48', 'D minor', 84, 'G3', 'D5', 'MN0313836', 'The longest track, with a laid-back funk groove. Pace your energy and keep phrases relaxed behind the beat.', 'run'),
  S('bad-thing-bunny-hop', 'bad thing (bunny hop)', '3:28', 'C minor', 170, 'G3', 'D5', 'MN0313835', 'The fastest song on the album. Slow it down, learn the words and short breaths, then build back up to speed.', 'breath', true, '2:30'),
  S('nowhere-nobody', 'nowhere, nobody', '2:52', 'B major', 70, 'A#3', 'B4', 'MN0313832', 'A slow closer in a narrow range. A good place to work on a soft, steady tone.', 'float', true, '2:21'),
];

export const FOCUSES = {
  warmup: { name: 'Warm-up', blurb: 'Wake the voice up gently.' },
  style: { name: 'Soft & airy', blurb: 'Breath, softness and a floating tone.' },
  pitch: { name: 'Pitch', blurb: 'Land on the note and stay there.' },
  runs: { name: 'Runs', blurb: 'Quick, clean groups of notes.' },
  harmony: { name: 'Harmony', blurb: 'Hold your line against another.' },
  range: { name: 'Range', blurb: 'Strengthen both ends of your voice.' },
};

const seq = (degs, b = 1, last = 2) => degs.map((d, i) => [d, i === degs.length - 1 ? last : b]);

// notes: [scale degree, beats] or [from, beats, to] for a glide.
// back: second line that keeps playing while you sing.
export const DRILLS = [
  { id: 'trill', focus: 'warmup', name: 'Lip trill five', sound: 'brrr', bpm: 110, dir: 'up', reps: 8, scored: false,
    tip: 'Let your lips flutter loosely. If the trill stalls, press your cheeks in gently with two fingers or hum on "ng" instead.',
    notes: seq([0, 1, 2, 3, 4, 3, 2, 1, 0], 0.5, 1.5) },
  { id: 'straw', focus: 'warmup', name: 'Straw glide', sound: 'hum through a straw', bpm: 80, dir: 'up', reps: 5, scored: false,
    tip: 'Hum through a straw into a little water, or on a narrow "oo". Keep the bubbles even all the way up and down.',
    notes: [[0, 3, 7], [7, 3, 0], [0, 1]] },
  { id: 'hum', focus: 'warmup', name: 'Hum to open', sound: 'mm → mah', bpm: 90, dir: 'up', reps: 6,
    tip: 'Hum the first three notes, then open to "mah" on the way down. Keep the buzz behind your nose.',
    notes: seq([0, 2, 4, 2, 0]) },

  { id: 'breath', focus: 'style', name: 'Steady exhale', sound: 'sss', kind: 'breath', secs: 15,
    tip: 'Breathe low and wide, then let the air out on an even "sss". Stop before you run empty.' },
  { id: 'float', focus: 'style', name: 'Floating hold', sound: 'hoo', bpm: 60, dir: 'up', reps: 5,
    tip: 'Start with a soft "h" and hold quietly. A little air in the tone is fine as long as the pitch stays put.',
    notes: [[4, 5]] },
  { id: 'swell', focus: 'style', name: 'Soft to full to soft', sound: 'oo', bpm: 60, dir: 'hold', reps: 4,
    tip: 'Grow from a whisper-soft start to your fullest easy sound, then fade back. Watch that the pitch does not rise with the volume.',
    notes: [[2, 8]] },
  { id: 'siren', focus: 'style', name: 'Gentle siren', sound: 'ng', bpm: 70, dir: 'up', reps: 5,
    tip: 'Slide up an octave and back like a faraway siren. Get lighter as you go higher so the voice does not flip.',
    notes: [[0, 3, 7], [7, 1], [7, 3, 0]] },

  { id: 'hold', focus: 'pitch', name: 'Match and hold', sound: 'ah', bpm: 70, dir: 'up', reps: 6,
    tip: 'Hear the note in your head before you sing it. Start right in the middle of the pitch.',
    notes: [[0, 4]] },
  { id: 'scale', focus: 'pitch', name: 'Slow scale', sound: 'nay', bpm: 84, dir: 'up', reps: 5,
    tip: 'Give each step the same weight. Half steps are where most singers drift.',
    notes: seq([0, 1, 2, 3, 4, 3, 2, 1, 0]) },
  { id: 'intervals', focus: 'pitch', name: 'Interval leaps', sound: 'yah', bpm: 76, dir: 'up', reps: 5,
    tip: 'Jump cleanly between notes without sliding. Think of the higher note before you leave the lower one.',
    notes: seq([0, 2, 0, 4, 0, 7, 4, 0], 1.5, 2) },

  { id: 'turn', focus: 'runs', name: 'Four-note turn', sound: 'ah', bpm: 80, dir: 'up', reps: 6,
    tip: 'Learn it slowly enough to hear every note. Speed comes from clarity.',
    notes: seq([4, 5, 4, 2, 4, 5, 4, 2, 0], 0.5, 2) },
  { id: 'run', focus: 'runs', name: 'Falling run', sound: 'oh', bpm: 76, dir: 'down', reps: 6, scale: 'pent',
    tip: 'Use one easy breath for the whole run. Keep your jaw still and let the notes fall.',
    notes: seq([5, 4, 3, 4, 3, 2, 3, 2, 1, 0], 0.5, 2) },
  { id: 'riff', focus: 'runs', name: 'Rising riff', sound: 'ay', bpm: 80, dir: 'up', reps: 6, scale: 'pent',
    tip: 'Accent the first note of each group of three to keep the riff in rhythm.',
    notes: seq([0, 1, 2, 1, 2, 3, 2, 3, 4, 5], 0.5, 2) },

  { id: 'third', focus: 'harmony', name: 'Third above', sound: 'oo', bpm: 72, dir: 'hold', reps: 4,
    tip: 'You sing the higher line while the piano keeps the lower one. Wear headphones so the mic hears only you.',
    notes: seq([2, 3, 4, 3, 2], 1.5, 3), back: seq([0, 1, 2, 1, 0], 1.5, 3) },
  { id: 'below', focus: 'harmony', name: 'Third below', sound: 'oo', bpm: 72, dir: 'hold', reps: 4,
    tip: 'This time your line sits underneath. Keep it warm and steady. Headphones help.',
    notes: seq([0, 1, 2, 1, -1, 0], 1.5, 3), back: seq([2, 3, 4, 3, 4, 2], 1.5, 3) },
  { id: 'pedal', focus: 'harmony', name: 'Hold against motion', sound: 'ah', bpm: 72, dir: 'hold', reps: 4,
    tip: 'Stay on one note while the chords move around you. Headphones help.',
    notes: [[4, 8]], back: [[0, 2], [-2, 2], [-4, 2], [0, 2]], chords: true },

  { id: 'low', focus: 'range', name: 'Descending low notes', sound: 'mum', bpm: 84, dir: 'down', reps: 8, zone: 'low',
    tip: 'Walk downward from the middle. Keep the sound speech-like and stop when it turns to fry.',
    notes: seq([4, 3, 2, 1, 0], 0.75, 2) },
  { id: 'mix', focus: 'range', name: 'Light mix climb', sound: 'gee', bpm: 96, dir: 'up', reps: 8, zone: 'high',
    tip: 'Use a bright, slightly whiny "gee" and keep the volume moderate as you climb.',
    notes: seq([0, 2, 4, 7, 4, 2, 0], 0.5, 1.5) },
  { id: 'arpeggio', focus: 'range', name: 'Octave-and-a-half arpeggio', sound: 'wee', bpm: 100, dir: 'up', reps: 6,
    tip: 'One breath up and back. Lighten at the top and let the way down feel like a sigh.',
    notes: seq([0, 2, 4, 7, 9, 11, 9, 7, 4, 2, 0], 0.5, 2) },
  { id: 'cooldown', focus: 'range', name: 'Cool-down sigh', sound: 'hoo', bpm: 70, dir: 'down', reps: 4,
    tip: 'Sigh gently downward to bring the voice back to speaking level.',
    notes: [[7, 4, 0], [0, 1]] },
];

export const songById = (id) => SONGS.find((s) => s.id === id);
export const drillById = (id) => DRILLS.find((d) => d.id === id);

// Turn a drill into timed notes (seconds) relative to a tonic.
export function buildPattern(drill, mode, bpm) {
  const scale = drill.scale === 'pent' ? SCALES[mode === 'minor' ? 'minorPentatonic' : 'pentatonic'] : SCALES[mode];
  const beat = 60 / bpm;
  const lay = (list) => {
    let t = 0;
    return list.map(([d, b, to]) => {
      const n = { t, dur: b * beat, off: degree(d, scale), to: to === undefined ? null : degree(to, scale), deg: d };
      t += n.dur;
      return n;
    });
  };
  const notes = lay(drill.notes);
  const back = drill.back ? lay(drill.back) : [];
  const offs = notes.flatMap((n) => (n.to === null ? [n.off] : [n.off, n.to]));
  const last = notes[notes.length - 1];
  return { notes, back, length: last.t + last.dur, span: [Math.min(...offs), Math.max(...offs)], scale };
}

export function targetAt(notes, t) {
  for (const n of notes) {
    if (t >= n.t && t < n.t + n.dur) {
      const f = (t - n.t) / n.dur;
      return { note: n, off: n.to === null ? n.off : n.off + (n.to - n.off) * f, into: t - n.t };
    }
  }
  return null;
}

// Summarize scored frames: [{cents|null}] where null means silence.
export function scoreFrames(frames, tol) {
  if (!frames.length) return { score: 0, voiced: 0, bias: 0, wobble: 0 };
  const v = frames.filter((c) => c !== null);
  const hits = v.filter((c) => Math.abs(c) <= tol).length;
  const near = v.filter((c) => Math.abs(c) < 200);
  const bias = near.length ? near.reduce((a, b) => a + b, 0) / near.length : 0;
  const wobble = near.length ? Math.sqrt(near.reduce((a, b) => a + (b - bias) ** 2, 0) / near.length) : 0;
  return { score: Math.round((100 * hits) / frames.length), voiced: v.length / frames.length, bias: Math.round(bias), wobble: Math.round(wobble) };
}

export function feedback(r, tol) {
  if (r.voiced < 0.25) return 'I could barely hear you. Move a little closer to the mic and try again.';
  if (r.score >= 85) return 'Right in the pocket. That was clean.';
  if (Math.abs(r.bias) > tol * 0.6) return r.bias < 0 ? `You sat a little flat, about ${-r.bias} cents under. Aim for the top edge of each note.` : `You sat a little sharp, about ${r.bias} cents over. Ease off the air and settle into each note.`;
  if (r.wobble > tol) return 'The pitch wandered. Try a slower tempo or a steadier stream of air.';
  if (r.voiced < 0.7) return 'Some notes dropped out. Take a fuller breath and carry the sound through.';
  return 'Good work. One more round should tighten it up.';
}
