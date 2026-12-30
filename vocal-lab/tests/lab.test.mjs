import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseNote, noteName, fitShift, drillRoots, keyName, shiftKey, midiToHz, hzToMidi, RANGE_LOW, RANGE_HIGH } from '../js/music.js';
import { SONGS, DRILLS, buildPattern, scoreFrames, drillById } from '../js/data.js';
import { createDetector, createHoldTracker } from '../js/pitch.js';

new Function(readFileSync(new URL('../js/stretch-worklet.js', import.meta.url), 'utf8'))();
const { StretchEngine } = globalThis;

test('notes round-trip', () => {
  assert.equal(parseNote('F2'), RANGE_LOW);
  assert.equal(parseNote('D5'), RANGE_HIGH);
  for (let m = 30; m < 90; m++) { assert.equal(parseNote(noteName(m)), m); assert.equal(parseNote(noteName(m, true)), m); }
});

test('every song fits F2–D5 with a small shift', () => {
  assert.equal(SONGS.length, 12);
  const shifts = Object.fromEntries(SONGS.map((s) => [s.id, fitShift(s.lo, s.hi, RANGE_LOW, RANGE_HIGH)]));
  for (const s of SONGS) { assert.ok(shifts[s.id].fits, s.id); assert.ok(drillById(s.drill)); }
  assert.equal(Object.values(shifts).filter((f) => f.shift === 0).length, 8);
  assert.equal(keyName(shiftKey(SONGS[2].key, shifts.petal.shift)), 'A minor');
  assert.equal(fitShift(50, 80, 55, 70).fits, false);
});

test('drills never leave the zone', () => {
  for (const d of DRILLS.filter((x) => x.notes)) for (const mode of ['major', 'minor']) {
    const { span } = buildPattern(d, mode, d.bpm);
    for (const dir of ['up', 'down', 'hold']) for (const [lo, hi] of [[41, 74], [55, 74], [48, 60]]) {
      for (const r of drillRoots({ lo, hi, span, pc: 3, dir, reps: 16 })) assert.ok(r + span[0] >= lo && r + span[1] <= hi, d.id);
    }
  }
  assert.deepEqual(drillRoots({ lo: 60, hi: 62, span: [0, 7], pc: 0 }), []);
});

const voice = (hz, sr, n) => Float32Array.from({ length: n }, (_, i) => { const t = (2 * Math.PI * hz * i) / sr; return 0.2 * Math.sin(t) + 0.15 * Math.sin(2 * t) + 0.08 * Math.sin(3 * t); });

test('pitch detector is accurate across F2–D5', () => {
  for (const sr of [44100, 48000]) {
    const det = createDetector(sr);
    for (let m = RANGE_LOW; m <= RANGE_HIGH; m++) {
      const r = det.detect(voice(midiToHz(m), sr, 4096));
      assert.ok(Math.abs(hzToMidi(r.hz) - m) < 0.1, `${noteName(m)} @${sr}: ${r.hz}`);
    }
    assert.equal(det.detect(new Float32Array(4096)).hz, 0);
  }
});

test('hold tracker needs a steady note', () => {
  const h = createHoldTracker(700);
  assert.equal(h.push(60, 0).note, null);
  assert.equal(h.push(60.1, 400).note, null);
  assert.equal(h.push(60, 750).note, 60);
  assert.equal(h.push(64, 800).note, null);
});

test('scoring', () => {
  assert.equal(scoreFrames([0, 10, 80, null], 40).score, 50);
  assert.equal(scoreFrames([], 40).score, 0);
});

function runEngine(params, secs = 4) {
  const sr = 48000, e = new StretchEngine(sr);
  e.load([voice(220, sr, sr * secs)]);
  e.setParams(params);
  e.playing = true;
  const out = [];
  const L = new Float32Array(128), R = new Float32Array(128);
  for (let i = 0; i < 4000 && e.playing; i++) { e.render(L, R); out.push(...L); }
  return { out: Float32Array.from(out), sr, e };
}

test('key and tempo change independently', () => {
  for (const [tempo, semis] of [[1, 0], [0.75, 0], [1, -3], [0.6, 5], [1, -12]]) {
    const { out, sr } = runEngine({ tempo, semis });
    assert.ok(Math.abs(out.length / sr - 4 / tempo) < 0.15, `length ${out.length / sr}`);
    const hz = createDetector(sr).detect(out.subarray(24000, 28096)).hz;
    assert.ok(Math.abs(hzToMidi(hz) - (57 + semis)) < 0.15, `${tempo}/${semis}: ${hz}`);
  }
});

test('looping stays inside the region', () => {
  const { e } = runEngine({ loop: [48000, 72000] }, 2);
  assert.ok(e.playing && e.pos <= 72000 + 2000);
});
