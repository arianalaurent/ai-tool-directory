// Independent tempo and key change: WSOLA time stretch followed by resampling.
// Loaded as an AudioWorklet in the browser and evaluated directly by the tests.

class StretchEngine {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.hop = Math.round(sampleRate * 0.02);
    this.frame = this.hop * 2;
    this.seek = Math.round(sampleRate * 0.01);
    this.win = new Float32Array(this.frame);
    for (let i = 0; i < this.frame; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.frame);
    this.ch = null;
    this.len = 0;
    this.pos = 0;
    this.tempo = 1;
    this.ratio = 1;
    this.loop = null;
    this.playing = false;
    this.ended = false;
    this.cap = this.frame * 8;
    this.fifo = [new Float32Array(this.cap), new Float32Array(this.cap)];
    this.tail = [new Float32Array(this.hop), new Float32Array(this.hop)];
    this.reset(0);
  }

  load(channels) {
    this.ch = channels.length > 1 ? [channels[0], channels[1]] : [channels[0], channels[0]];
    this.len = channels[0].length;
    this.playing = false;
    this.reset(0);
  }

  reset(pos) {
    this.pos = Math.max(0, Math.min(this.len, pos));
    this.fill = 0;
    this.read = 0;
    this.prev = -1;
    this.ended = false;
    this.tail[0].fill(0);
    this.tail[1].fill(0);
  }

  setParams({ tempo, semis, loop }) {
    if (tempo !== undefined) this.tempo = tempo;
    if (semis !== undefined) this.ratio = Math.pow(2, semis / 12);
    if (loop !== undefined) this.loop = loop;
  }

  sample(c, i) {
    return i >= 0 && i < this.len ? this.ch[c][i] : 0;
  }

  // Find the offset near `target` that best continues the previous frame.
  align(target) {
    const nat = this.prev + this.hop;
    const src = this.ch[0];
    const n = this.hop;
    if (nat + n >= this.len || target - this.seek < 0 || target + this.seek + n >= this.len) return target;
    const score = (cand, stride) => {
      let xy = 0, yy = 1e-9;
      for (let i = 0; i < n; i += stride) {
        const y = src[cand + i];
        xy += src[nat + i] * y;
        yy += y * y;
      }
      return xy / Math.sqrt(yy);
    };
    let best = target, bestScore = score(target, 8);
    for (let o = -this.seek; o <= this.seek; o += 6) {
      const s = score(target + o, 8);
      if (s > bestScore) { bestScore = s; best = target + o; }
    }
    const center = best;
    bestScore = -Infinity;
    for (let o = -5; o <= 5; o++) {
      const cand = Math.max(target - this.seek, Math.min(target + this.seek, center + o));
      const s = score(cand, 3);
      if (s > bestScore) { bestScore = s; best = cand; }
    }
    return best;
  }

  produce() {
    if (this.loop && this.pos >= this.loop[1]) { this.pos = this.loop[0]; this.prev = -1; }
    if (this.pos >= this.len) return false;
    const { hop, win } = this;
    const step = hop * (this.tempo / this.ratio);
    let at = Math.floor(this.pos);
    const first = this.prev < 0;
    if (!first) at = Math.abs(step - hop) < 1e-6 ? this.prev + hop : this.align(at);
    const stereo = this.ch[0] !== this.ch[1];
    for (let c = 0; c < 2; c++) {
      const out = this.fifo[c], tail = this.tail[c];
      if (c === 1 && !stereo) { out.set(this.fifo[0].subarray(this.fill, this.fill + hop), this.fill); tail.set(this.tail[0]); break; }
      for (let i = 0; i < hop; i++) {
        const v = this.sample(c, at + i);
        out[this.fill + i] = first ? v : tail[i] + v * win[i];
        tail[i] = this.sample(c, at + hop + i) * win[hop + i];
      }
    }
    this.fill += hop;
    this.prev = at;
    this.pos += step;
    return true;
  }

  render(L, R) {
    const n = L.length;
    if (!this.playing || !this.ch) { L.fill(0); R.fill(0); return; }
    const [A, B] = this.fifo;
    for (let i = 0; i < n; i++) {
      while (this.read + 2 >= this.fill) {
        const drop = Math.floor(this.read) - 1;
        if (drop > 0) {
          A.copyWithin(0, drop, this.fill);
          B.copyWithin(0, drop, this.fill);
          this.fill -= drop;
          this.read -= drop;
        }
        if (!this.produce()) {
          L.fill(0, i); R.fill(0, i);
          this.playing = false;
          this.ended = true;
          return;
        }
      }
      const k = Math.floor(this.read), f = this.read - k;
      if (f === 0) { L[i] = A[k]; R[i] = B[k]; }
      else { L[i] = hermite(A, k, f); R[i] = hermite(B, k, f); }
      this.read += this.ratio;
    }
  }
}

function hermite(x, k, f) {
  const a = k > 0 ? x[k - 1] : x[k], b = x[k], c = x[k + 1], d = x[k + 2];
  const c1 = 0.5 * (c - a), c2 = a - 2.5 * b + 2 * c - 0.5 * d, c3 = 0.5 * (d - a) + 1.5 * (b - c);
  return ((c3 * f + c2) * f + c1) * f + b;
}

if (typeof registerProcessor === 'function') {
  class StretchProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.e = new StretchEngine(sampleRate);
      this.tick = 0;
      this.gen = 0;
      this.port.onmessage = ({ data: m }) => {
        const e = this.e;
        if (m.gen !== undefined) this.gen = m.gen;
        if (m.type === 'load') e.load(m.channels);
        else if (m.type === 'unload') { e.ch = null; e.len = 0; e.playing = false; }
        else if (m.type === 'play') { if (e.ended) e.reset(e.loop ? e.loop[0] : 0); e.playing = !!e.ch; }
        else if (m.type === 'pause') e.playing = false;
        else if (m.type === 'seek') e.reset(m.pos * sampleRate);
        else if (m.type === 'params') e.setParams({ tempo: m.tempo, semis: m.semis, loop: m.loop === undefined ? undefined : m.loop && [m.loop[0] * sampleRate, m.loop[1] * sampleRate] });
      };
    }
    process(_, outputs) {
      const [L, R] = outputs[0];
      const was = this.e.playing;
      this.e.render(L, R || new Float32Array(L.length));
      if ((was && !this.e.playing) || (this.e.playing && ++this.tick % 12 === 0)) {
        this.port.postMessage({ gen: this.gen, pos: Math.min(this.e.pos, this.e.len) / sampleRate, ended: this.e.ended });
      }
      return true;
    }
  }
  registerProcessor('stretch', StretchProcessor);
} else {
  globalThis.StretchEngine = StretchEngine;
}
