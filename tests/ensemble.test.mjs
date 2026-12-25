import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectTake } from "../lib/compare-takes.ts";
import { ensembleDifferences } from "../lib/ensemble.ts";
import { analysisRequest, readDifferences } from "../lib/practice-ai.ts";

// Unrepeated phrases, an independent noisy beat, sustained bass and backing.
// Moving a lead note must not move the drummer or transpose the harmony.
function ensemble({
  step = 0.6,
  offset = 0.19,
  lag = 0,
  shift = 0,
  root = 36,
  drums = true,
  backing = true,
  fills = false,
  parts,
} = {}) {
  const sr = 16000;
  const samples = new Float32Array(Math.ceil(sr * (step * 22 + offset)));
  function add(at, duration, pitch, level, pluck = false, source) {
    const f = 440 * 2 ** ((pitch - 69) / 12);
    for (let i = 0; i < sr * duration; i++) {
      const t = i / sr,
        a = 2 * Math.PI * t * f;
      const env =
        Math.min(1, t / 0.009, (duration - t) / 0.035) *
        (pluck ? Math.exp(-t * 3) : 1);
      if (source) {
        const voice = source === "voice";
        const p = voice ? a + 0.65 * Math.sin(2 * Math.PI * t * 5.5) : a;
        const sound = voice
          ? Math.sin(p) +
            0.62 * Math.sin(2 * p) +
            0.44 * Math.sin(3 * p) +
            0.2 * Math.sin(4 * p)
          : Math.exp(-2.6 * t) *
            (Math.sin(p) +
              0.43 * Math.sin(2 * p) +
              0.27 * Math.sin(3 * p) +
              Math.exp(-5 * t) *
                (0.21 * Math.sin(4 * p) +
                  0.14 * Math.sin(5 * p) +
                  0.11 * Math.sin(6 * p) +
                  0.085 * Math.sin(7 * p)));
        samples[Math.round(at * sr) + i] +=
          level *
          sound *
          Math.min(1, t / (voice ? 0.04 : 0.004), (duration - t) / 0.025);
        continue;
      }
      samples[Math.round(at * sr) + i] +=
        level *
        env *
        (Math.sin(a) +
          (pluck ? 0.42 : 0.25) * Math.sin(2 * a) +
          (pluck ? 0.28 : 0.45) * Math.sin(3 * a));
    }
  }
  let seed = 12;
  for (let i = 0; i < 22; i++) {
    const at = offset + step * i;
    if (drums)
      for (let j = 0; j < sr * 0.07; j++) {
        seed = (seed * 16807) % 2147483647;
        samples[Math.round(sr * at) + j] +=
          0.25 * ((2 * seed) / 2147483647 - 1) * Math.exp(-j / 255);
      }
    if (drums && fills && i % 4 !== 3) {
      for (let j = 0; j < sr * 0.06; j++) {
        seed = (seed * 16807) % 2147483647;
        samples[Math.round(sr * (at + step * 0.5)) + j] +=
          0.135 * ((2 * seed) / 2147483647 - 1) * Math.exp(-j / 210);
      }
    }
    if (backing && i % 4 === 0) {
      for (const [key, level] of [
        [0, 0.16],
        [16, 0.06],
        [19, 0.07],
      ])
        add(at, Math.min(4, 22 - i) * step, root + key, level);
    }
  }
  for (const [beat, key] of [
    [1, 31],
    [2.5, 28],
    [3, 24],
    [5, 34],
    [6, 31],
    [6.5, 28],
    [8, 24],
    [9, 28],
    [10.5, 31],
    [11, 34],
  ])
    add(
      offset + beat * step + (beat >= 5 && beat <= 8 ? lag : 0),
      step * (parts?.timing === "voice" ? 0.48 : 0.42),
      root + key,
      0.18,
      true,
      parts?.timing,
    );
  for (const [beat, key, length] of [
    [12, 24, 1],
    [13, 28, 0.5],
    [13.5, 31, 1.5],
    [15, 34, 0.85],
  ])
    add(
      offset + beat * step,
      length * step,
      root + key + shift,
      parts?.pitch ? 0.16 : 0.14,
      false,
      parts?.pitch,
    );
  if (fills) add(offset + step * 13.12, 0.24, root + 43, 0.275, true);
  return samples;
}
test("tracks beat and chord changes without a repeated phrase in both directions", async () => {
  for (const opts of [
    { step: 0.6, root: 36, lag: -0.16, shift: 1 },
    { step: 0.8, root: 38, lag: 0.21, shift: -1, offset: 0.43 },
  ]) {
    const data = await inspectTake(ensemble(opts));
    const [timing, pitch] = data;
    assert.equal(timing?.basis, "pulse", JSON.stringify(data));
    assert.equal(pitch?.basis, "chord", JSON.stringify(data));
    assert.ok(Math.abs(timing.delta - 1000 * opts.lag) <= 30);
    assert.equal(pitch.delta, opts.shift);
    assert.ok(Math.abs(timing.second - opts.step * 5) < 1);
    assert.ok(Math.abs(pitch.second - opts.step * 12) < 1);
    assert.deepEqual(readDifferences(JSON.stringify(data), 20), data);
    const req = analysisRequest(
      Buffer.of(1),
      "audio/pcm",
      20,
      "band",
      "Korean",
      data,
    );
    assert.match(req.instructions, /percussion pulse/);
    assert.match(req.instructions, /bass and backing/);
    assert.doesNotMatch(req.instructions, /similar melodic phrase at/);
  }
});
test("clean and offbeat mixes, absent percussion or bass do not imply errors", async () => {
  for (const opts of [
    {},
    { lag: 0.3 },
    { lag: 0.17, drums: false },
    { shift: -1, backing: false },
  ]) {
    const mix = await ensembleDifferences(ensemble(opts));
    assert.deepEqual(
      mix,
      { timing: undefined, pitch: undefined },
      JSON.stringify(opts),
    );
  }
});
test("follows the lead through a high fill and softer intervening drum hits", async () => {
  for (const [step, root, lag, shift] of [
    [0.68, 34, -0.19, 1],
    [0.735, 39, 0.17, -1],
    [0.68, 34, 0, 0],
    [0.735, 39, 0.3675, 0],
  ]) {
    const mix = await ensembleDifferences(
      ensemble({ step, root, lag, shift, fills: true }),
    );
    if (!shift) {
      assert.deepEqual(mix, { timing: undefined, pitch: undefined });
      continue;
    }
    assert.equal(mix.pitch?.delta, shift, JSON.stringify(mix));
    assert.equal(mix.pitch.count, 4);
    assert.ok(
      Math.abs(mix.timing?.delta - lag * 1000) <= 30,
      JSON.stringify(mix),
    );
    assert.ok(Math.abs(mix.timing.second - 5 * step) < 1);
    assert.ok(Math.abs(mix.pitch.second - 12 * step) < 1);
  }
});
test("attributes the actual notes, including exchanged parts and indistinct tones", async () => {
  for (const parts of [
    { timing: "guitar", pitch: "voice" },
    { timing: "voice", pitch: "guitar" },
    undefined,
  ]) {
    const mix = await ensembleDifferences(
      ensemble({ step: 0.76, lag: 0.16, shift: -1, parts }),
    );
    for (const kind of ["timing", "pitch"]) {
      assert.ok(mix[kind], JSON.stringify({ parts, mix }));
      assert.equal(
        mix[kind].part,
        parts?.[kind],
        JSON.stringify({ parts, mix }),
      );
    }
    const data = Object.values(mix);
    assert.deepEqual(readDifferences(JSON.stringify(data), 18), data);
    const req = analysisRequest(
      Buffer.of(1),
      "audio/pcm",
      18,
      "band",
      "Korean",
      data,
    );
    const labels = [
      ...req.instructions.matchAll(/likely part from note timbre: (\w+)/g),
    ].map((m) => m[1]);
    assert.deepEqual(
      labels,
      parts
        ? Object.values(parts).map((p) => (p === "voice" ? "vocals" : p))
        : [],
    );
  }
});
test("rejects invented or contradictory evidence before reserving an AI request", () => {
  const d = {
    kind: "pitch",
    basis: "chord",
    withinTake: true,
    count: 3,
    second: 1,
    until: 4,
    delta: 1,
  };
  for (const extra of [
    { basis: "unknown" },
    { part: "someone" },
    { part: "voice", basis: undefined, withinTake: undefined },
    { basis: "pulse" },
    { peer: 8 },
    { withinTake: undefined },
    { delta: 2 },
  ]) {
    assert.equal(
      readDifferences(JSON.stringify([{ ...d, ...extra }]), 10),
      null,
    );
  }
});
