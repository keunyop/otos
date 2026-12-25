import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectTake } from "../lib/compare-takes.ts";
import { readDifferences, analysisRequest } from "../lib/practice-ai.ts";

// Independent synthetic attacks. Rotate the affected measures and the
// direction, with unrelated high notes over changing chords.
function rehearsal(dir = 1, step = 0.56, transpose = 0, toms = true) {
  const sr = 16000;
  const mix = new Float32Array(Math.round((step * 48 + 1) * sr));
  let seed = 487;
  function add(at, d, fn) {
    for (let j = 0; j < sr * d; j++) {
      seed = (seed * 16807) % 2147483647;
      mix[Math.round(at * sr) + j] +=
        fn(j / sr, seed / 1073741824 - 1) *
        Math.min(1, j / 48, (d * sr - j) / 480);
    }
  }
  const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);
  for (let i = 0; i < 48; i++) {
    const beat = 0.32 + i * step;
    const bar = Math.floor(i / 4);
    const delta = (b) => (bar === b ? dir : 0);
    const base = [36, 41, 38, 43][Math.floor(i / 2) % 4] + transpose;
    const dur = step * 0.66;
    add(beat + delta(2) * 0.16, dur, (t) => {
      const a = 2 * Math.PI * t * freq(base + delta(8));
      return (
        0.17 *
        (Math.sin(a) + 0.38 * Math.sin(a * 2) + 0.1 * Math.sin(a * 3)) *
        Math.exp(-t)
      );
    });
    for (const n of [0, base - transpose === 38 ? 3 : 4, 7]) {
      const f = freq(base + 24 + n - delta(4));
      add(
        beat - delta(6) * 0.16 + 0.001 * n,
        dur,
        (t) =>
          0.08 *
          (Math.sin(t * 2 * Math.PI * f) +
            0.28 * Math.sin(t * 4 * Math.PI * f)) *
          Math.exp(-3 * t),
      );
    }
    const drum = beat + delta(10) * 0.16;
    add(drum, 0.09, (t, noise) => 0.12 * noise * Math.exp(-40 * t));
    if (toms && (i % 2 === 0 || bar === 5))
      add(drum, 0.29, (t) => {
        const a = t * Math.PI * 2 * freq(48 + delta(5));
        return (
          0.21 * (Math.sin(a) + 0.57 * Math.sin(1.61 * a)) * Math.exp(-13 * t)
        );
      });
    if (i % 3 === 0)
      add(
        beat + 0.02,
        dur,
        (t) => 0.055 * Math.sin(2 * Math.PI * freq(72 + (i % 10)) * t),
      );
  }
  return mix;
}

test("finds six independent deviations in one take, in either direction", async () => {
  for (const [dir, step, transpose] of [
    [1, 0.56, 0],
    [-1, 0.7, -3],
  ]) {
    const audio = rehearsal(dir, step, transpose);
    const found = await inspectTake(audio);
    assert.equal(found.length, 6, JSON.stringify(found));
    const duration = audio.length / 16000;
    assert.deepEqual(readDifferences(JSON.stringify(found), duration), found);
    const expected = [
      ["bass", "timing", 2, 160],
      ["keys", "pitch", 4, -1],
      ["drums", "pitch", 5, 1],
      ["keys", "timing", 6, -160],
      ["bass", "pitch", 8, 1],
      ["drums", "timing", 10, 160],
    ];
    found.forEach((d, i) => {
      const [part, kind, bar, delta] = expected[i];
      assert.equal(d.part, part);
      assert.equal(d.kind, kind);
      assert.ok(Math.abs(d.second - (0.32 + 4 * step * bar)) < 1);
      assert.ok(
        Math.abs(d.delta - dir * delta) <= (kind === "timing" ? 20 : 0),
      );
      assert.ok(d.count >= 3 && d.count <= 4);
    });
    const req = analysisRequest(
      Buffer.of(0),
      "audio/pcm",
      duration,
      "band",
      "Korean",
      found,
    );
    assert.equal(req.text.format.schema.properties.moments.maxItems, 6);
    assert.match(req.instructions, /keyboard/);
    assert.match(req.instructions, /similar pitched drum strikes/);
    for (const bad of [
      [...found, found[0]],
      [found[0], found[0]],
      [{ ...found[2], basis: "harmony" }],
      [{ ...found[1], part: "drums" }],
      [{ ...found[3], basis: undefined }],
    ]) {
      assert.equal(readDifferences(JSON.stringify(bad), duration), null);
    }
  }
});
test("clean hits stay quiet and broadband percussion has no inferred tuning", async () => {
  assert.deepEqual(await inspectTake(rehearsal(0, 0.65, -2)), []);
  const findings = await inspectTake(rehearsal(1, 0.56, 0, false));
  assert.ok(findings.some((d) => d.part === "drums" && d.kind === "timing"));
  assert.ok(!findings.some((d) => d.part === "drums" && d.kind === "pitch"));
});
