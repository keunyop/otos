// One shared STFT for percussive attacks, low sustained notes and pitched
// partials. 16 kHz mono, 10 ms hop. Retain features, not isolated recordings.
export const size = 2048,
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
export const bin = (key: number) =>
  (440 * 2 ** ((key - 69) / 12) * size) / 16000;
export function spectrum(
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

export function median(values: number[]) {
  values.sort((a, b) => a - b);
  const mid = values.length >> 1;
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

type Note = { at: number; key: number; end?: number };

// Examine only the offending notes. Measuring the whole rounded interval
// would let a loud but correctly timed accompaniment decide the label.
export function sourceHint(
  samples: Float32Array,
  notes: Note[],
): { part?: "voice" | "guitar" } {
  const re = new Float64Array(size),
    im = re.slice();
  // Bound synchronous work for long repeated phrases.
  const count = Math.min(12, notes.length);
  const votes = Array.from({ length: count }, (_, i) => {
    const index = Math.floor((i * notes.length) / count);
    const { at, key, end } = notes[index];
    const fundamental = bin(key);
    const stop = Math.min(
      at + 42,
      end ?? Infinity,
      notes[index + 1]?.at ?? Infinity,
    );
    const track: { cents: number; level: number; h: number[] }[] = [];
    for (let t = at + 4; t <= stop - 3; t += 3) {
      spectrum(samples, t * hop, re, im);
      // Interpolate the fundamental, then follow its moving partials.
      let k = Math.round(fundamental);
      if (re[k - 1] > re[k] && re[k - 1] > re[k + 1]) k--;
      else if (re[k + 1] > re[k]) k++;
      if (!re[k] || re[k] <= re[k - 1] || re[k] <= re[k + 1]) continue;
      const center =
        k +
        (0.5 * (re[k - 1] - re[k + 1])) / (re[k - 1] + re[k + 1] - 2 * re[k]);
      const cents = 1200 * Math.log2(center / fundamental);
      if (Math.abs(cents) > 45) continue;
      const partial = (n: number) => {
        const b = Math.round(n * center);
        const peak = Math.max(re[b - 1], re[b], re[b + 1]);
        const floor = (re[b - 3] + re[b + 3]) / 2;
        return Math.max(0, peak - floor) / re[k];
      };
      const h = [2, 3, 4, 5, 6, 7, 8].map(partial);
      track.push({ cents, level: re[k], h });
    }
    if (track.length < 4) return;
    const head = track.slice(0, 3);
    // Exclude the release of short notes. An abrupt cutoff can otherwise
    // look like a pluck even if the sound sustained until that point.
    const onset = median(head.map((p) => p.level));
    while (track.length > 4 && track[track.length - 1].level < onset * 0.5)
      track.pop();
    const tail = track.slice(-3);
    const ratio = median(tail.map((p) => p.level)) / onset;
    const medianCents = median(track.map((p) => p.cents));
    const drift = median(track.map((p) => Math.abs(p.cents - medianCents)));
    const env = head[0].h.map((_, j) => median(head.map((p) => p.h[j])));
    const late = tail[0].h.map((_, j) => median(tail.map((p) => p.h[j])));
    // Plucked strings have a strong harmonic attack that fades faster
    // in the upper partials. A short decay alone also occurs on keys.
    const bright = env.slice(2).filter((x) => x > 0.035).length;
    const fades = env
      .slice(2)
      .filter((x, i) => x > 0.035 && late[i + 2] * ratio < x * 0.65).length;
    if (
      drift < 3 &&
      ratio < 0.88 &&
      bright >= 3 &&
      fades >= 2 &&
      env[0] > 0.08 &&
      env[1] > 0.06 &&
      Math.max(...env) < 0.7
    )
      return "guitar";
    // Look for both a sustained resonant vowel and pitch modulation.
    const resonance = Math.max(...late.slice(0, 4));
    if (
      track.length >= 6 &&
      drift >= 3 &&
      drift <= 22 &&
      ratio > 0.78 &&
      resonance > 0.3 &&
      late.filter((x) => x > 0.08).length >= 2
    )
      return "voice";
  });
  // Require agreement across the phrase. Abstain for mixed or sparse
  // evidence, including a line with just one very prominent attack.
  const part = votes.find((v) => v !== undefined);
  if (
    !part ||
    votes.some((v) => v && v !== part) ||
    votes.filter(Boolean).length < Math.max(2, (count * 2) / 3)
  )
    return {};
  return { part };
}
