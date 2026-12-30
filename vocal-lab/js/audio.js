import { midiToHz, hzToMidi } from './music.js';
import { createDetector } from './pitch.js';

let ctx = null;
let master = null;
let wave = null;

export function audioCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(comp).connect(ctx.destination);
    const h = [0, 1, 0.55, 0.32, 0.2, 0.12, 0.08, 0.05, 0.03, 0.02];
    wave = ctx.createPeriodicWave(new Float32Array(h.length), Float32Array.from(h));
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  return ctx;
}

// A group of scheduled notes that can be cancelled together.
export function createVoice(volume = 1) {
  const c = audioCtx();
  const bus = c.createGain();
  bus.gain.value = volume;
  bus.connect(master);
  const live = new Set();

  function tone(midi, at, dur, { vol = 0.22, to = null, sustain = false } = {}) {
    const o = c.createOscillator();
    const g = c.createGain();
    const f = c.createBiquadFilter();
    o.setPeriodicWave(wave);
    o.frequency.setValueAtTime(midiToHz(midi), at);
    if (to !== null) o.frequency.exponentialRampToValueAtTime(midiToHz(to), at + dur);
    // Extra body on low notes so small speakers carry them.
    const v = vol * (midi < 52 ? 1.35 : midi > 68 ? 0.85 : 1);
    f.type = 'lowpass';
    f.frequency.setValueAtTime(Math.min(6000, midiToHz(midi) * 10), at);
    f.frequency.exponentialRampToValueAtTime(Math.max(500, midiToHz(midi) * 3), at + Math.max(0.3, dur));
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(v, at + 0.012);
    const end = at + Math.max(0.08, dur);
    g.gain.setTargetAtTime(v * (sustain || to !== null ? 0.7 : 0.35), at + 0.012, sustain || to !== null ? 1.5 : 0.5);
    g.gain.setTargetAtTime(0, end, 0.06);
    o.connect(f).connect(g).connect(bus);
    o.start(at);
    o.stop(end + 0.4);
    live.add(o);
    o.onended = () => { live.delete(o); g.disconnect(); };
  }

  return {
    tone,
    chord(midis, at, dur, vol = 0.12) { midis.forEach((m) => tone(m, at, dur, { vol })); },
    click(at, accent) {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = accent ? 1500 : 1000;
      g.gain.setValueAtTime(0.12, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
      o.connect(g).connect(bus);
      o.start(at); o.stop(at + 0.06);
      live.add(o);
      o.onended = () => live.delete(o);
    },
    stop() {
      bus.gain.setTargetAtTime(0, c.currentTime, 0.02);
      for (const o of live) { try { o.stop(c.currentTime + 0.1); } catch { /* already stopped */ } }
      setTimeout(() => bus.disconnect(), 300);
    },
  };
}

let keys = null;
export function playKey(midi, dur = 1.1) {
  const c = audioCtx();
  keys ||= createVoice();
  keys.tone(midi, c.currentTime, dur);
}
export function playChord(midis, dur = 1.4) {
  const c = audioCtx();
  keys ||= createVoice();
  keys.chord(midis, c.currentTime, dur);
}

// ---------- Microphone ----------
const listeners = new Set();
const stateListeners = new Set();
let mic = null;
let opening = null;
let users = new Set();

export const micOn = () => !!mic;
export const micStream = () => mic?.stream;
export function onPitch(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function onMicState(fn) { stateListeners.add(fn); return () => stateListeners.delete(fn); }
const emitState = () => stateListeners.forEach((fn) => fn(!!mic));

function micError(e) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return 'This browser cannot use the microphone here. Open the lab over https in Chrome or Safari.';
  if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return 'Microphone access is blocked. Allow it in your browser’s site settings, then try again.';
  if (e?.name === 'NotFoundError') return 'No microphone found. Plug one in and try again.';
  return 'The microphone could not start. Close other apps using it and try again.';
}

// Reference-counted by owner name so several features can share one stream.
export async function acquireMic(owner) {
  users.add(owner);
  const c = audioCtx();
  if (mic) return;
  opening ||= (async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const src = c.createMediaStreamSource(stream);
      const an = c.createAnalyser();
      const det = createDetector(c.sampleRate);
      an.fftSize = det.size > 2048 ? 4096 : 2048;
      src.connect(an);
      const buf = new Float32Array(an.fftSize);
      let recent = [];
      const timer = setInterval(() => {
        an.getFloatTimeDomainData(buf);
        const r = det.detect(buf);
        let midi = r.hz ? hzToMidi(r.hz) : 0;
        if (midi) {
          recent.push(midi);
          if (recent.length > 3) recent.shift();
          if (recent.length === 3) midi = [...recent].sort((a, b) => a - b)[1];
        } else recent = [];
        const frame = { midi, hz: r.hz, level: r.level, now: performance.now() };
        listeners.forEach((fn) => fn(frame));
      }, 33);
      mic = { stream, src, timer };
      stream.getAudioTracks()[0].onended = () => { users.clear(); closeMic(); };
      emitState();
    } catch (e) {
      users.clear();
      throw new Error(micError(e));
    } finally { opening = null; }
  })();
  await opening;
  if (!users.size) closeMic();
}

function closeMic() {
  if (!mic) return;
  clearInterval(mic.timer);
  mic.stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  mic.src.disconnect();
  mic = null;
  emitState();
}

export function releaseMic(owner) {
  users.delete(owner);
  if (!users.size) closeMic();
}

// ---------- Recording ----------
export async function startRecording() {
  if (!window.MediaRecorder) throw new Error('This browser cannot record audio. Try Chrome or Safari.');
  await acquireMic('rec');
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported?.(t));
  let rec;
  try { rec = new MediaRecorder(mic.stream, type ? { mimeType: type } : undefined); }
  catch { releaseMic('rec'); throw new Error('Recording could not start in this browser.'); }
  const chunks = [];
  const trace = [];
  const t0 = performance.now();
  let n = 0;
  const off = onPitch((f) => { if (n++ % 2 === 0) trace.push(f.midi ? Math.round(f.midi * 10) / 10 : 0); });
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((res) => {
    rec.onstop = () => {
      off();
      releaseMic('rec');
      res({ blob: new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' }), dur: (performance.now() - t0) / 1000, trace });
    };
  });
  rec.start(500);
  return {
    elapsed: () => (performance.now() - t0) / 1000,
    stop() { if (rec.state !== 'inactive') rec.stop(); return done; },
  };
}

// ---------- Song player ----------
let node = null;
let nodeReady = null;
let out = null;

export const player = {
  playing: false, pos: 0, dur: 0, gen: 0, onchange: null, peaks: null, volume: 0.9,

  async ensure() {
    const c = audioCtx();
    if (!c.audioWorklet) throw new Error('This browser cannot change key and speed. Try a current version of Chrome or Safari.');
    nodeReady ||= c.audioWorklet.addModule(new URL('./stretch-worklet.js', import.meta.url)).then(() => {
      node = new AudioWorkletNode(c, 'stretch', { numberOfInputs: 0, outputChannelCount: [2] });
      out = c.createGain();
      out.gain.value = this.volume;
      node.connect(out).connect(c.destination);
      node.port.onmessage = ({ data }) => {
        if (data.gen !== this.gen) return;
        this.pos = data.pos;
        if (data.ended) this.playing = false;
        this.onchange?.();
      };
    }).catch((e) => { nodeReady = null; throw e; });
    await nodeReady;
    return c;
  },
  send(m) { node?.port.postMessage(m); },
  async load(blob) {
    const c = await this.ensure();
    const ticket = ++this.gen;
    let buf;
    try { buf = await c.decodeAudioData(await blob.arrayBuffer()); }
    catch { throw new Error('That file could not be read. Try an MP3, M4A or WAV file without copy protection.'); }
    if (ticket !== this.gen) return false;
    const channels = [];
    for (let i = 0; i < Math.min(2, buf.numberOfChannels); i++) channels.push(buf.getChannelData(i).slice());
    const N = 600, peaks = new Float32Array(N), per = Math.floor(buf.length / N) || 1;
    for (let i = 0; i < N; i++) {
      let m = 0;
      for (let j = i * per; j < Math.min(buf.length, (i + 1) * per); j += 8) m = Math.max(m, Math.abs(channels[0][j]));
      peaks[i] = m;
    }
    const top = Math.max(0.01, ...peaks);
    this.peaks = peaks.map((p) => p / top);
    this.dur = buf.duration; this.pos = 0; this.playing = false;
    node.port.postMessage({ type: 'load', channels, gen: this.gen }, channels.map((a) => a.buffer));
    return true;
  },
  unload() { this.gen++; this.send({ type: 'unload', gen: this.gen }); this.playing = false; this.pos = 0; this.dur = 0; this.peaks = null; },
  play() { audioCtx(); if (this.pos >= this.dur - 0.05) this.seek(0); this.playing = true; this.send({ type: 'play' }); this.onchange?.(); },
  pause() { this.playing = false; this.send({ type: 'pause' }); this.onchange?.(); },
  seek(t) { this.pos = Math.max(0, Math.min(this.dur, t)); this.gen++; this.send({ type: 'seek', pos: this.pos, gen: this.gen }); this.onchange?.(); },
  set({ tempo, semis, loop }) { this.send({ type: 'params', tempo, semis, loop }); },
  setVolume(v) { this.volume = v; if (out) out.gain.value = v; },
};
