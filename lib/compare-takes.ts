// Compare the most prominent pitched line in two takes of the same arrangement.
// Input is the same 16 kHz mono PCM used for playback. Times below are 10 ms frames.
type Note = { at: number; end: number; key: number; power: number };
export type Difference = {
  kind: "timing" | "pitch";
  second: number;
  until: number;
  count: number;
  delta: number; // milliseconds or semitones, positive = late or high
};

const windowSize = 512;
const taper = Float64Array.from(
  { length: windowSize },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (windowSize - 1)),
);
const bins = Array.from({ length: 30 }, (_, i) => {
  const hz = 440 * 2 ** ((i + 54 - 69) / 12);
  return 2 * Math.cos((2 * Math.PI * hz) / 4000);
});

// A Hann-windowed Goertzel bank. Reject diffuse frames (e.g. drum hits)
// and short-lived peaks rather than interpreting each one as a new note.
async function melody(samples: Float32Array, signal?: AbortSignal) {
  const mono = new Float32Array(Math.floor(samples.length / 4) + windowSize);
  for (let i = 0; i < mono.length - windowSize; i++) {
    const j = 4 * i;
    mono[i + windowSize / 2] =
      (samples[j] + samples[j + 1] + samples[j + 2] + samples[j + 3]) / 4;
  }
  const frame = new Float64Array(windowSize);
  const runs: Note[] = [];
  let peak = 0;
  for (let pos = 0; pos + windowSize <= mono.length; pos += 40) {
    const at = pos / 40;
    if (at % 200 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      signal?.throwIfAborted();
    }
    let energy = 0;
    for (let i = 0; i < frame.length; i++) {
      frame[i] = mono[pos + i] * taper[i];
      energy += frame[i] * frame[i];
    }
    if (energy < 1e-6) continue;
    let power = 0,
      key = -1;
    for (let k = 0; k < bins.length; k++) {
      let a = 0,
        b = 0;
      const coefficient = bins[k];
      for (let i = 0; i < frame.length; i++) {
        const next = frame[i] + coefficient * a - b;
        b = a;
        a = next;
      }
      const value = a * a + b * b - coefficient * a * b;
      if (value > power) {
        power = value;
        key = k;
      }
    }
    if (power < energy * windowSize * 0.012) continue;
    peak = Math.max(peak, power);
    const last = runs.at(-1);
    if (last && last.key === key && at - last.end <= 2) {
      last.end = at + 1;
      last.power = Math.max(last.power, power);
    } else runs.push({ at, end: at + 1, key, power });
  }
  return runs.filter((n) => n.end - n.at >= 14 && n.power >= peak * 0.08);
}

function median(values: number[]) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

// Find a single shared start offset from repeated pitch/time agreements.
// Warping each beat independently would erase the timing errors we want.
function align(reference: Note[], played: Note[]) {
  const votes = new Map<number, number[]>();
  for (const r of reference) {
    for (const p of played) {
      const delay = p.at - r.at;
      if (delay > 150) break;
      if (delay < -150 || r.key !== p.key) continue;
      const bin = Math.round(delay / 8);
      const group = votes.get(bin) ?? [];
      group.push(delay);
      votes.set(bin, group);
    }
  }
  const best = [...votes.values()].sort(
    (a, b) => b.length - a.length || Math.abs(median(a)) - Math.abs(median(b)),
  )[0];
  if (
    !best ||
    best.length < Math.max(3, Math.min(reference.length, played.length) * 0.35)
  )
    return null;
  return median(best);
}

export async function compareTakes(
  played: Float32Array,
  reference: Float32Array,
  signal?: AbortSignal,
): Promise<Difference[] | null> {
  const target = await melody(played, signal);
  const guide = await melody(reference, signal);
  const offset = align(guide, target);
  if (offset === null) return null;
  const pairs = [];
  let next = 0;
  for (const r of guide) {
    let score = Infinity,
      match = -1;
    for (let j = next; j < target.length; j++) {
      const p = target[j];
      const gap = p.at - r.at - offset;
      if (gap > 40) break;
      const distance = Math.abs(p.key - r.key);
      if (gap < -40 || distance > 2) continue;
      const cost = Math.abs(gap) + distance * 12;
      if (cost < score) {
        score = cost;
        match = j;
      }
    }
    if (match < 0) continue;
    next = match + 1;
    const p = target[match];
    pairs.push({
      at: r.at + offset,
      end: p.end,
      timing: p.at - r.at - offset,
      pitch: p.key - r.key,
    });
  }
  if (pairs.length < Math.max(5, Math.max(target.length, guide.length) * 0.6))
    return null;
  const findings: Difference[] = [];
  for (const kind of ["timing", "pitch"] as const) {
    // Require a series moving in the same direction, not a single shaky peak.
    const runs: (typeof pairs)[] = [];
    let run: typeof pairs = [];
    for (const pair of pairs) {
      const last = run.at(-1);
      const eligible =
        kind === "timing"
          ? Math.abs(pair.timing) >= 10 && pair.pitch === 0
          : pair.pitch !== 0 && Math.abs(pair.timing) <= 10;
      if (
        !eligible ||
        (last &&
          (pair.at - last.at > 160 ||
            Math.abs(last[kind] - pair[kind]) > (kind === "pitch" ? 0 : 8)))
      )
        run = [];
      if (!eligible) continue;
      if (!run.length) runs.push(run);
      run.push(pair);
    }
    const top = runs.sort((a, b) => b.length - a.length)[0];
    if (top && top.length >= 3) {
      const second = Math.max(
        0,
        Math.round(Math.min(top[0].at, top[0].at + top[0].timing) / 100),
      );
      const until = Math.min(
        Math.ceil(played.length / 16000),
        Math.max(second + 1, Math.round(top[top.length - 1].end / 100)),
      );
      if (second < until)
        findings.push({
          kind,
          second,
          until,
          count: top.length,
          delta: median(top.map((p) => p[kind])) * (kind === "timing" ? 10 : 1),
        });
    }
  }
  return findings.sort((a, b) => a.second - b.second);
}
