import type { Difference } from "./compare-takes";
import { bin, median } from "./timbre.ts";

// The same 10 ms frames as the melody detector. Keep just the low and
// middle bins for chord attacks and decaying drum resonances.
type Frame = { band: Float32Array; air: number };
type Hit = { at: number; strength: number; root: number };
type Part = "bass" | "keys" | "drums";
type Peak = { frequency: number; level: number; rise: number };
function spectralPeaks(now: Float32Array, before: Float32Array) {
  const peaks: Peak[] = [];
  for (let k = 5; k < now.length - 1; k++) {
    const a = now[k - 1],
      b = now[k],
      c = now[k + 1];
    if (b <= a || b <= c) continue;
    const offset = (0.5 * (a - c)) / (a + c - 2 * b);
    peaks.push({
      frequency: k + offset,
      level: b,
      rise: b - Math.max(before[k - 1], before[k], before[k + 1]),
    });
  }
  return peaks;
}
const midi = (f: number) => 69 + 12 * Math.log2(f / bin(69));
function strongest(hits: Hit[], separation: number) {
  const max = Math.max(0, ...hits.map((h) => h.strength));
  const out: Hit[] = [];
  for (const h of hits) {
    if (h.strength < max * 0.22) continue;
    const last = out.at(-1);
    if (!last || h.at - last.at >= separation) out.push(h);
    else if (h.strength > last.strength) out[out.length - 1] = h;
  }
  return out;
}

// Require a sustained low fundamental with an octave partial, to reject
// low-frequency kick sweeps and the bottom notes of a piano voicing.
function bassHit(frames: Frame[], t: number, peaks: Peak[]) {
  const low = peaks
    .filter((p) => p.frequency < bin(46) && p.rise > p.level * 0.42)
    .sort((a, b) => b.rise - a.rise)[0];
  if (!low) return;
  const pitches: number[] = [];
  for (let j = t + 6; j <= t + 15; j += 3) {
    const band = frames[j].band;
    let k = Math.round(low.frequency);
    if (band[k - 1] > band[k] && band[k - 1] > band[k + 1]) k--;
    else if (band[k + 1] > band[k]) k++;
    const b = band[k],
      a = band[k - 1],
      c = band[k + 1];
    if (b < low.level * 0.45 || b <= a || b <= c) continue;
    const f = k + (0.5 * (a - c)) / (a + c - 2 * b);
    const oct = Math.round(2 * f);
    if (Math.max(band[oct - 1], band[oct], band[oct + 1]) < b * 0.1) continue;
    pitches.push(midi(f));
  }
  if (pitches.length < 3) return;
  const key = median(pitches);
  if (pitches.filter((p) => Math.abs(p - key) < 0.48).length < 3) return;
  return { at: t - 4, root: Math.round(key) % 12, strength: low.rise };
}

// Keys are inferred from several independent, stable notes struck together.
// Require a complete triad and use its weakest attack as the evidence.
function keysHit(frames: Frame[], t: number, peaks: Peak[]) {
  const rises = new Float32Array(12);
  const later = frames[t + 9].band;
  for (const p of peaks) {
    if (
      p.frequency < bin(45) - 0.4 ||
      p.frequency > bin(76) ||
      p.rise < p.level * 0.45
    )
      continue;
    const key = midi(p.frequency),
      k = Math.round(p.frequency);
    if (Math.abs(key - Math.round(key)) > 0.4 || later[k] < p.level * 0.32)
      continue;
    const pc = Math.round(key) % 12;
    rises[pc] = Math.max(rises[pc], p.rise);
  }
  let root = -1,
    strength = 0;
  for (let i = 0; i < 12; i++) {
    const third = Math.max(rises[(i + 3) % 12], rises[(i + 4) % 12]);
    const fifth = rises[(i + 7) % 12];
    const weakest = Math.min(rises[i], third, fifth);
    // Prefer balanced voicings to a drum resonance and its neighbours.
    const score =
      weakest *
      (0.5 + (0.5 * weakest) / (Math.max(rises[i], third, fifth) || 1));
    if (score > strength) {
      strength = score;
      root = i;
    }
  }
  if (root < 0 || strength < Math.max(...rises) * 0.14) return;
  return { at: t - 4, root, strength };
}
function attacks(frames: Frame[]) {
  const bass: Hit[] = [],
    keys: Hit[] = [],
    drums: Hit[] = [];
  for (let t = 8; t < frames.length - 16; t++) {
    const peaks = spectralPeaks(frames[t].band, frames[t - 8].band);
    const low = bassHit(frames, t, peaks);
    if (low) bass.push(low);
    const chord = keysHit(frames, t, peaks);
    if (chord) keys.push(chord);
    const level = frames[t].air;
    if (
      level > frames[t - 1].air &&
      level >= frames[t + 1].air &&
      level > frames[t - 3].air * 1.8
    )
      drums.push({ at: t, root: 0, strength: level });
  }
  return {
    bass: strongest(bass, 18),
    keys: strongest(keys, 18),
    drums: strongest(drums, 12),
  };
}

function nearest(hits: Hit[], at: number, tolerance: number) {
  let best: Hit | undefined;
  for (const h of hits) {
    if (h.at > at + tolerance) break;
    if (
      Math.abs(h.at - at) <= tolerance &&
      (!best || Math.abs(h.at - at) < Math.abs(best.at - at))
    )
      best = h;
  }
  return best;
}

type Event = { at: number; offset: number };
function run(events: Event[], tolerance: number, maxGap: number) {
  let best: Event[] = [],
    group: Event[] = [];
  for (const e of events) {
    if (
      group.length &&
      (e.at - group.at(-1)!.at > maxGap ||
        Math.abs(e.offset - group[0].offset) > tolerance)
    )
      group = [];
    if (!e.offset) {
      group = [];
      continue;
    }
    group.push(e);
    if (group.length >= 3 && group.length > best.length) best = group;
  }
  return best;
}
function finding(
  part: Part,
  basis: "ensemble" | "harmony" | "resonance",
  events: Event[],
): Difference {
  const timing = basis === "ensemble";
  const second = Math.max(0, Math.round(events[0].at / 100));
  return {
    part,
    basis,
    withinTake: true,
    kind: timing ? "timing" : "pitch",
    count: events.length,
    second,
    until: Math.max(second + 1, Math.round((events.at(-1)!.at + 40) / 100)),
    delta: Math.round(median(events.map((e) => e.offset))) * (timing ? 10 : 1),
  };
}

// Two other sections must agree on the beat. The candidate part must
// have played in sync elsewhere, otherwise a constant offbeat is ambiguous.
function timing(part: Part, hits: Hit[], anchor: Hit[], other: Hit[]) {
  const events: Event[] = [];
  for (const a of anchor) {
    const b = nearest(other, a.at, 5);
    if (!b) continue;
    const center = Math.round((a.at + b.at) / 2);
    const h = nearest(hits, center, 28);
    if (!h) continue;
    const d = h.at - center;
    events.push({ at: center, offset: Math.abs(d) >= 10 ? d : 0 });
  }
  const group = run(events, 4, 125);
  if (!group.length) return;
  const first = group[0].at,
    last = group.at(-1)!.at;
  const pulse = median(group.slice(1).map((e, i) => e.at - group[i].at));
  if (
    pulse < 32 ||
    group.some(
      (e, i) =>
        Math.abs(e.offset) > pulse * 0.4 ||
        (i && Math.abs(e.at - group[i - 1].at - pulse) > 6),
    )
  )
    return;
  if (
    !events.some((e) => !e.offset && e.at < first) ||
    !events.some((e) => !e.offset && e.at > last)
  )
    return;
  return finding(part, "ensemble", group);
}

// A disagreement alone cannot tell us which instrument changed key.
// Only use roots corroborated in other bass/chord pairs from this take.
function harmony(bass: Hit[], keys: Hit[], part: "bass" | "keys") {
  const pairs = keys.flatMap((k) => {
    const b = nearest(bass, k.at, 6);
    return b ? [{ at: k.at, bass: b.root, keys: k.root }] : [];
  });
  const support = new Uint16Array(12);
  for (const p of pairs) if (p.bass === p.keys) support[p.bass]++;
  const events = pairs.map((p) => {
    const played = p[part],
      backing = p[part === "bass" ? "keys" : "bass"];
    const delta = ((played - backing + 18) % 12) - 6;
    const clear =
      Math.abs(delta) === 1 && support[backing] >= 2 && !support[played];
    return { at: p.at, offset: clear ? delta : 0 };
  });
  const group = run(events, 0, 125);
  if (
    group.length &&
    pairs.some((p) => p.at < group[0].at && p.bass === p.keys) &&
    pairs.some((p) => p.at > group.at(-1)!.at && p.bass === p.keys)
  )
    return finding(part, "harmony", group);
}

// A pitched drum can have two decaying modes that are not integer
// harmonics. Compare the same mode ratio before and after a change.
// No tuning claim for ordinary noisy percussion or a single fill.
function resonance(frames: Frame[], drums: Hit[]) {
  const strikes = [];
  for (const { at } of drums) {
    if (at + 22 >= frames.length) continue;
    const peaks = spectralPeaks(
      frames[at + 6].band,
      frames[at - 6].band,
    ).filter((p) => {
      const k = Math.round(p.frequency);
      return (
        p.rise > p.level * 0.68 &&
        frames[at + 21].band[k] < p.level * 0.45 &&
        frames[at + 10].band[k] > p.level * 0.25
      );
    });
    const base = peaks
      .filter((p) => p.frequency >= 13 && p.frequency <= 33)
      .sort((a, b) => b.level - a.level)[0];
    if (!base) continue;
    const mode = peaks.find(
      (p) =>
        p.frequency > base.frequency * 1.43 &&
        p.frequency < base.frequency * 1.85 &&
        p.level > base.level * 0.18 &&
        p.level < base.level,
    );
    if (mode)
      strikes.push({
        at,
        // The second mode helps when the lowest one overlaps a bass partial.
        key: (midi(base.frequency) + midi(mode.frequency)) / 2,
        ratio: mode.frequency / base.frequency,
      });
  }
  if (strikes.length < 7) return;
  for (const seed of strikes) {
    const same = strikes.filter((h) => Math.abs(h.ratio - seed.ratio) < 0.05);
    const center = median(same.map((h) => h.key));
    const usual = same.filter((h) => Math.abs(h.key - center) < 0.28);
    if (usual.length < 4 || usual.length <= same.length / 2) continue;
    const group = run(
      same.map((h) => {
        const shift = h.key - center;
        return {
          at: h.at,
          offset:
            Math.abs(shift - Math.round(shift)) < 0.3 && Math.abs(shift) < 2.3
              ? Math.round(shift)
              : 0,
        };
      }),
      0,
      140,
    );
    if (
      group.length &&
      usual[0].at < group[0].at &&
      usual.at(-1)!.at > group.at(-1)!.at
    )
      return finding("drums", "resonance", group);
  }
}

export function rhythmSection(frames: Frame[]) {
  const { bass, keys, drums } = attacks(frames);
  return [
    timing("bass", bass, keys, drums),
    timing("keys", keys, bass, drums),
    timing("drums", drums, bass, keys),
    harmony(bass, keys, "bass"),
    harmony(bass, keys, "keys"),
    resonance(frames, drums),
  ].filter((d): d is Difference => !!d);
}
