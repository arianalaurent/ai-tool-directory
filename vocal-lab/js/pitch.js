// YIN pitch detection on a mono Float32Array.

export function rms(buf) {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / buf.length);
}

export function createDetector(sampleRate, { minHz = 70, maxHz = 1000, threshold = 0.15, gate = 0.006 } = {}) {
  const factor = Math.max(1, Math.floor(sampleRate / 16000));
  const sr = sampleRate / factor;
  const maxLag = Math.ceil(sr / minHz);
  const minLag = Math.max(2, Math.floor(sr / maxHz));
  const win = Math.round(sr * 0.03);
  const need = win + maxLag + 2;
  const x = new Float32Array(need);
  const d = new Float32Array(maxLag + 2);
  const size = need * factor;

  function detect(buf) {
    const level = rms(buf);
    if (level < gate) return { hz: 0, level, clarity: 0 };
    const off = buf.length - size;
    if (off < 0) throw new Error(`Need ${size} samples`);
    let mean = 0;
    for (let i = 0; i < need; i++) {
      let s = 0;
      for (let k = 0; k < factor; k++) s += buf[off + i * factor + k];
      x[i] = s / factor;
      mean += x[i];
    }
    mean /= need;
    for (let i = 0; i < need; i++) x[i] -= mean;

    let run = 0;
    d[0] = 1;
    for (let lag = 1; lag <= maxLag + 1; lag++) {
      let sum = 0;
      for (let i = 0; i < win; i++) {
        const diff = x[i] - x[i + lag];
        sum += diff * diff;
      }
      run += sum;
      d[lag] = run === 0 ? 1 : (sum * lag) / run;
    }

    let best = -1;
    for (let lag = minLag; lag <= maxLag; lag++) {
      if (d[lag] < threshold) {
        while (lag < maxLag && d[lag + 1] < d[lag]) lag++;
        best = lag;
        break;
      }
    }
    if (best < 0) {
      // Breathy voices rarely dip below the strict threshold.
      let m = minLag;
      for (let lag = minLag; lag <= maxLag; lag++) if (d[lag] < d[m]) m = lag;
      if (d[m] > 0.35) return { hz: 0, level, clarity: 1 - d[m] };
      best = m;
    }
    const a = d[best - 1], b = d[best], c = d[best + 1];
    const den = a + c - 2 * b;
    const shift = den > 0 ? Math.max(-1, Math.min(1, (0.5 * (a - c)) / den)) : 0;
    return { hz: sr / (best + shift), level, clarity: 1 - b };
  }

  return { detect, size };
}

// Tracks how long a single note has been held steadily.
export function createHoldTracker(holdMs = 700, tol = 0.6) {
  let samples = [];
  let since = 0;
  let last = 0;
  return {
    reset() { samples = []; since = 0; },
    push(midi, now) {
      if (!midi) {
        if (now - last > 200) samples = [];
        return { progress: 0, note: null };
      }
      last = now;
      const ref = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : midi;
      if (!samples.length || Math.abs(midi - ref) > tol) { samples = [midi]; since = now; }
      else samples.push(midi);
      const progress = Math.min(1, (now - since) / holdMs);
      const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
      return { progress, note: progress >= 1 ? Math.round(avg) : null, avg };
    },
  };
}
