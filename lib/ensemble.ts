import type { Difference } from "./compare-takes";

// One shared STFT for percussive attacks, low sustained notes and pitched
// partials. 16 kHz mono, 10 ms hop. Retain features, not isolated recordings.
const size = 2048,
  hop = 160;
const hann = Float64Array.from(
  { length: size },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
);
const cos = hann.map((_, i) => Math.cos((2 * Math.PI * i) / size));
const sin = hann.map((_, i) => -Math.sin((2 * Math.PI * i) / size));
const rev = Uint16Array.from(hann, (_, i) => {
  let n = 0;
  for (let k = 1; k < size; k *= 2) {
    n = n * 2 + (i & 1);
    i >>= 1;
  }
  return n;
});
const bin = (key: number) => (440 * 2 ** ((key - 69) / 12) * size) / 16000;
const partials = Array.from({ length: 32 }, (_, i) =>
  [1, 2, 3].map((h) => Math.round(bin(i + 52) * h)),
);
function spectrum(
  samples: Float32Array,
  at: number,
  re: Float64Array,
  im: Float64Array,
) {
  im.fill(0);
  for (let i = 0; i < size; i++)
    re[rev[i]] = (samples[at + i - size / 2] ?? 0) * hann[i];
  for (let half = 1; half < size; half *= 2) {
    const step = size / (2 * half);
    for (let base = 0; base < size; base += 2 * half) {
      for (let i = base, k = 0; i < base + half; i++, k += step) {
        const j = i + half;
        const r = cos[k] * re[j] - sin[k] * im[j],
          s = sin[k] * re[j] + cos[k] * im[j];
        re[j] = re[i] - r;
        im[j] = im[i] - s;
        re[i] += r;
        im[i] += s;
      }
    }
  }
  for (let i = 0; i < size / 2; i++) re[i] = Math.sqrt(re[i] ** 2 + im[i] ** 2);
}

type Frame = {
  air: number;
  bass: number;
  low: number;
  key: number;
  strength: number;
  attack: number;
  salience: Float32Array;
  chord: Float32Array;
};
function median(values: number[]) {
  values.sort((a, b) => a - b);
  const mid = values.length >> 1;
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}
async function features(samples: Float32Array, signal?: AbortSignal) {
  const re = new Float64Array(size),
    im = re.slice();
  const history = Array.from({ length: 7 }, () => new Float32Array(size / 2));
  const frames: Frame[] = [];
  for (let at = 0; at + hop <= samples.length; at += hop) {
    const t = frames.length;
    if (t % 100 === 0) {
      await new Promise((r) => setTimeout(r, 0));
      signal?.throwIfAborted();
    }
    // High-frequency transient envelope on the short, unwindowed hop.
    let air = 0;
    for (let i = at + 2; i < at + hop; i++)
      air += (samples[i] - 2 * samples[i - 1] + samples[i - 2]) ** 2;
    spectrum(samples, at, re, im);
    const prev = history[(t + 1) % 7];
    const salience = new Float32Array(partials.length);
    let key = 0,
      strength = 0,
      attack = 0;
    for (let i = 0; i < partials.length; i++) {
      const [a, b, c] = partials[i];
      const h = re[a] * re[b] * re[c];
      salience[i] = Math.cbrt(h);
      if (h > strength) {
        strength = h;
        key = i + 52;
      }
      // Simultaneous increases in three partials are evidence of a
      // pitched attack. Broadband percussion alone has no stable pitch.
      if (t >= 6 && re[a] > prev[a] && re[b] > prev[b] && re[c] > prev[c]) {
        const rise = (re[a] - prev[a]) * (re[b] - prev[b]) * (re[c] - prev[c]);
        if (rise > attack && re[a] > re[a - 2] && re[a] > re[a + 2])
          attack = rise;
      }
    }
    let peak = 5;
    for (let k = 6; k <= 19; k++) if (re[k] > re[peak]) peak = k;
    const offset = Math.max(
      -0.5,
      Math.min(
        0.5,
        (0.5 * (re[peak - 1] - re[peak + 1])) /
          (re[peak - 1] + re[peak + 1] - 2 * re[peak] || 1),
      ),
    );
    const bass = Math.round(69 + 12 * Math.log2((peak + offset) / bin(69)));
    // Accumulate accompaniment chroma from local spectral peaks, excluding
    // the fundamental of the foreground note and its upper partials.
    const chord = new Float32Array(12);
    for (let k = 20; k < 120; k++) {
      if (re[k] <= re[k - 1] || re[k] <= re[k + 1]) continue;
      const multiple = Math.round(k / bin(key));
      if (multiple > 0 && Math.abs(k - multiple * bin(key)) < 1.6) continue;
      // A single FFT bin spans much of a semitone in the lower register.
      const offset =
        (0.5 * (re[k - 1] - re[k + 1])) / (re[k - 1] + re[k + 1] - 2 * re[k]);
      const pitch = Math.round(69 + 12 * Math.log2((k + offset) / bin(69)));
      chord[pitch % 12] += re[k];
    }
    history[t % 7].set(re.subarray(0, size / 2));
    frames.push({
      air: Math.sqrt(air),
      bass,
      low: re[peak],
      key,
      strength: Math.cbrt(strength),
      attack: Math.cbrt(attack),
      salience,
      chord,
    });
  }
  return frames;
}

function peaks(values: number[], minimum: number, distance: number) {
  const found: number[] = [];
  for (let i = 1; i < values.length - 1; i++) {
    if (
      values[i] < minimum ||
      values[i] <= values[i - 1] ||
      values[i] < values[i + 1]
    )
      continue;
    const last = found.at(-1);
    if (last === undefined || i - last >= distance) found.push(i);
    else if (values[i] > values[last]) found[found.length - 1] = i;
  }
  return found;
}
// Vote with pairs, not just adjacent gaps. Fills can split a beat, and
// regularly accented beats carry more information than quiet subdivisions.
function pulse(transients: number[], air: number[]) {
  const votes = Array.from({ length: 114 }, () => ({ weight: 0, count: 0 }));
  for (let i = 0; i < transients.length; i++) {
    const t = transients[i];
    for (let j = i + 1; j < transients.length; j++) {
      const u = transients[j],
        d = u - t;
      if (d > 113) break;
      votes[d].weight += Math.sqrt(air[t] * air[u]);
      votes[d].count++;
    }
  }
  let best = 0,
    step = 0;
  for (let n = 32; n <= 110; n++) {
    let score = 0,
      count = 0,
      sum = 0;
    for (let d = n - 3; d <= n + 3; d++) {
      const vote = votes[d];
      score += vote.weight * (1 - Math.abs(d - n) / 6);
      count += vote.count;
      sum += d * vote.count;
    }
    if (count >= Math.max(6, transients.length * 0.33) && score > best) {
      best = score;
      step = sum / count;
    }
  }
  return step;
}

function percussionTiming(frames: Frame[]): Difference | undefined {
  const air = frames.map((f) => f.air);
  const peakAir = Math.max(...air);
  // Reinforce softer percussion coinciding with a low-frequency attack.
  const lowRise = frames.map((f, i) =>
    Math.max(0, f.low - (frames[i - 6]?.low ?? f.low)),
  );
  const peakRise = Math.max(...lowRise);
  const transients = peaks(air, peakAir * 0.22, 15).filter(
    (t) =>
      air[t] >= peakAir * 0.36 ||
      (peakRise > 0 && Math.max(...lowRise.slice(t, t + 8)) > peakRise * 0.45),
  );
  const step = pulse(transients, air);
  if (!step) return;
  // A string attack can leak into the drum band. Demand another transient
  // one beat away before letting it vote on local beat phase.
  const beats = transients.filter((t, i) =>
    transients
      .slice(Math.max(0, i - 4), i + 5)
      .some((other) => Math.abs(Math.abs(t - other) - step) <= 3),
  );
  const rises = frames.map((f) => f.attack);
  const onsets = peaks(rises, Math.max(...rises) * 0.28, 16).map((t) => t - 3);
  // A half-beat pickup is common. Estimate phase modulo the eighth note
  // and resolve the sign only if most attacks favor one quarter-note grid.
  const events = onsets
    .map((at) => {
      const near = beats.filter((t) => Math.abs(at - t) < 2 * step);
      if (near.length < 3) return;
      // Use local phase consensus so one extra drum hit can't veto a run.
      // Keep the phase continuous even around the half-beat boundary.
      const wrap = (d: number) => d - Math.round(d / step) * step;
      const errors = near.map((t) => wrap(at - t - 0.5));
      const groups = errors.map((e) => {
        let weight = 0;
        const offsets: number[] = [];
        errors.forEach((v, j) => {
          const offset = wrap(v - e);
          if (Math.abs(offset) <= 4) {
            weight += air[near[j]];
            offsets.push(offset);
          }
        });
        return { weight, offsets, center: e };
      });
      const top = groups.sort((a, b) => b.weight - a.weight)[0];
      if (
        top.offsets.length < 3 ||
        top.weight <= near.reduce((sum, t) => sum + air[t], 0) * 0.6
      )
        return;
      return { at, gap: wrap(top.center + median(top.offsets)) };
    })
    .filter((e) => e !== undefined);
  let best: Difference | undefined;
  for (let i = 0; i < events.length; i++) {
    const start = events[i];
    if (Math.abs(start.gap) < 10 || Math.abs(start.gap) > step * 0.41) continue;
    const group = [];
    for (let j = i; j < events.length; j++) {
      const e = events[j];
      if (group.length && e.at - group[group.length - 1].at > step * 2) break;
      const d = e.gap - start.gap;
      // Only include a syncopated pickup when its phase is unambiguous.
      if (Math.abs(d) > 3 && Math.abs(Math.abs(d) - step / 2) > 2) continue;
      group.push(e);
    }
    const main = group.filter((e) => Math.abs(e.gap - start.gap) <= 3);
    if (
      main.length < 3 ||
      main.length <= group.length * 0.6 ||
      group.length > 12
    )
      continue;
    const lag = Math.round(
      median(
        group.map(
          (e) =>
            e.gap - (Math.round((2 * (e.gap - start.gap)) / step) * step) / 2,
        ),
      ),
    );
    if (Math.abs(lag) < 10 || Math.abs(lag) > 40) continue;
    const last = group[group.length - 1].at;
    if (
      !events.some(
        (e) =>
          e.at < start.at &&
          start.at - e.at < step * 4 &&
          Math.min(Math.abs(e.gap), step / 2 - Math.abs(e.gap)) < 5,
      ) ||
      !events.some(
        (e) =>
          e.at > last &&
          e.at - last < step * 4 &&
          Math.min(Math.abs(e.gap), step / 2 - Math.abs(e.gap)) < 5,
      )
    )
      continue;
    if (!best || group.length > best.count)
      best = {
        withinTake: true,
        basis: "pulse",
        kind: "timing",
        second: Math.max(0, Math.round((start.at - Math.max(lag, 0)) / 100)),
        until: Math.round((last + step / 2) / 100),
        count: group.length,
        delta: lag * 10,
      };
  }
  return best;
}

// Track simultaneous harmonic peaks through brief changes of dominance.
// A note must actually lead the mix for part of its lifetime. A quiet
// sustained backing chord is not a sequence of melody notes.
function foreground(frames: Frame[], floor: number) {
  const threshold = Math.max(...frames.map((f) => f.strength)) * 0.17;
  type Tone = { at: number; end: number; key: number; lead: number };
  const tones: Tone[] = [];
  const active: (Tone | undefined)[] = Array(partials.length);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (f.low < floor || f.strength < threshold) continue;
    for (let j = 0; j < partials.length; j++) {
      const key = j + 52;
      if (
        f.salience[j] < Math.max(threshold, f.strength * 0.49) ||
        (j > 0 && f.salience[j] < f.salience[j - 1]) ||
        (j + 1 < partials.length && f.salience[j] < f.salience[j + 1])
      )
        continue;
      let note = active[j];
      if (!note || i - note.end > 7) {
        note = { at: i, end: i + 1, key, lead: 0 };
        active[j] = note;
        tones.push(note);
      }
      note.end = i + 1;
      if (f.key === key) note.lead++;
    }
  }
  return tones.filter(
    (n) => n.end - n.at >= 16 && n.lead >= 10 && n.lead >= (n.end - n.at) / 4,
  );
}

function chordPitch(frames: Frame[]): Difference | undefined {
  const floor = Math.max(...frames.map((f) => f.low)) * 0.09;
  const line = foreground(frames, floor);
  let best: Difference | undefined;
  // Look for a common semitone displacement over a stable bass and a
  // separately supported major/minor harmony. Ignore isolated passing notes.
  for (let i = 0; i < line.length - 2; i++) {
    const start = line[i].at;
    for (let j = i + 2; j < Math.min(line.length, i + 9); j++) {
      const end = line[j].end;
      if (end - start > 600) break;
      if (end - start < 100 || (best && best.count >= j - i + 1)) continue;
      // A short accompaniment note can briefly dominate a different
      // register. Only skip a single isolated leap bracketed by the line.
      const window = line.slice(i, j + 1);
      const notes = window.filter((n, k) => {
        if (!k || k === window.length - 1 || n.end - n.at > 45) return true;
        const prev = window[k - 1].key,
          next = window[k + 1].key;
        return !(
          Math.abs(prev - next) <= 8 &&
          Math.min(Math.abs(n.key - prev), Math.abs(n.key - next)) >= 7 &&
          Math.max(Math.abs(n.key - prev), Math.abs(n.key - next)) >= 12
        );
      });
      if (
        notes.length < 3 ||
        window.length - notes.length > 1 ||
        (best && best.count >= notes.length)
      )
        continue;
      if (
        notes.some(
          (n, k) =>
            k > 0 &&
            (n.at - notes[k - 1].end > 55 || n.at < notes[k - 1].end - 10),
        )
      )
        continue;
      const bass = new Float64Array(12),
        chord = bass.slice();
      for (let t = start; t < end; t++) {
        const f = frames[t];
        if (f.low >= floor) bass[f.bass % 12]++;
        for (let k = 0; k < 12; k++) chord[k] += f.chord[k];
      }
      const root = bass.indexOf(Math.max(...bass));
      if (bass[root] < (end - start) * 0.68) continue;
      const weight = (k: number) => chord[(root + k) % 12];
      const third = weight(3) > weight(4) ? 3 : 4;
      const max = Math.max(...chord);
      if (!max || weight(7) < max * 0.14 || weight(third) < max * 0.14)
        continue;
      const harmony = [0, third, 7, 10];
      const classes = notes.map((n) => (n.key + 12 - root) % 12);
      if (
        new Set(classes).size < 3 ||
        classes.filter((k) => harmony.includes(k)).length > 1
      )
        continue;
      const directions = [-1, 1].filter((d) => {
        const corrected = classes.map((k) => (k + 12 - d) % 12);
        return (
          corrected.every((k) => harmony.includes(k)) &&
          corrected.includes(0) &&
          corrected.includes(7)
        );
      });
      if (directions.length === 1)
        best = {
          withinTake: true,
          basis: "chord",
          kind: "pitch",
          count: notes.length,
          delta: directions[0],
          second: Math.round(start / 100),
          until: Math.round(end / 100),
        };
    }
  }
  return best;
}

export async function ensembleDifferences(
  samples: Float32Array,
  signal?: AbortSignal,
) {
  const frames = await features(samples, signal);
  return { timing: percussionTiming(frames), pitch: chordPitch(frames) };
}
