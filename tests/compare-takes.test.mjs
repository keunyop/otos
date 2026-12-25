import { test } from "node:test";
import assert from "node:assert/strict";
import { compareTakes, inspectTake } from "../lib/compare-takes.ts";
import {
  analysisRequest,
  readFeedback,
  readDifferences,
} from "../lib/practice-ai.ts";

const rate = 16000;
// Independent, synthesized exercises. The moving phrase can occur first or
// last and its rhythm and pitch need not change together.
function exercise({
  step = 0.6,
  lag = 0,
  shift = 0,
  first = false,
  count = 3,
  transpose = 0,
} = {}) {
  const keys = [
    64, 67, 60, 62, 64, 60, 67, 65, 69, 64, 67, 60, 62, 64, 60, 67, 65, 69,
  ];
  const pcm = new Float32Array(Math.ceil((keys.length + 1) * step * rate));
  keys.forEach((key, i) => {
    const from = first ? 4 : 13;
    const change = i >= from && i < from + count;
    const at = Math.round((0.23 + i * step + (change ? lag : 0)) * rate);
    const frequency =
      440 * 2 ** ((key + transpose + (change ? shift : 0) - 69) / 12);
    const duration = Math.floor(rate * step * 0.54);
    for (let j = 0; j < duration; j++)
      pcm[at + j] +=
        0.5 *
        Math.sin((Math.PI * j) / duration) *
        Math.sin((2 * Math.PI * frequency * j) / rate);
  });
  return pcm;
}

test("one take finds temporary timing and pitch shifts in either pass", async () => {
  for (const [first, step, lag, shift, transpose] of [
    [false, 0.6, -0.15, -1, 2],
    [true, 0.82, 0.19, 1, -1],
  ]) {
    const results = await inspectTake(
      exercise({ step, lag, shift, first, transpose }),
    );
    assert.equal(results.length, 2);
    const timing = results.find((d) => d.kind === "timing");
    const pitch = results.find((d) => d.kind === "pitch");
    assert.equal(timing.count, 3);
    assert.ok(Math.abs(timing.delta - lag * 1000) <= 20);
    assert.equal(pitch.delta, shift);
    assert.equal(pitch.count, 3);
    assert.equal(
      pitch.second,
      Math.round(0.23 + (first ? 4 : 13) * step + lag),
    );
    assert.equal(pitch.peer, Math.round(0.23 + (first ? 13 : 4) * step));
    assert.deepEqual(readDifferences(JSON.stringify(results), 18), results);
    const prompt = analysisRequest(
      Buffer.of(0),
      "audio/pcm",
      18,
      "band",
      "Korean",
      results,
    ).instructions;
    assert.match(prompt, /Only this recording/);
    assert.doesNotMatch(prompt, /selected a reference/);
  }
});

test("one take abstains for clean, isolated, offbeat and silent passages", async () => {
  for (const pcm of [
    exercise(),
    exercise({ count: 1, lag: 0.2, shift: 1 }),
    exercise({ lag: 0.3 }),
    new Float32Array(rate * 6),
  ])
    assert.deepEqual(await inspectTake(pcm), []);
  const shift = {
    kind: "pitch",
    second: 5,
    until: 8,
    delta: -1,
    count: 3,
    withinTake: true,
    peer: 0,
  };
  for (const data of [
    [{ ...shift, peer: 20 }],
    [{ ...shift, peer: 5 }],
    [{ ...shift, peer: undefined }],
    [shift, { kind: "timing", second: 1, until: 3, delta: 110, count: 4 }],
  ])
    assert.equal(readDifferences(JSON.stringify(data), 12), null);
});
function line({ delay = 0, shift = 0, offset = 0, gain = 1 } = {}) {
  const result = new Float32Array(12 * rate);
  const notes = [
    60, 64, 68, 71, 67, 62, 65, 69, 63, 70, 66, 61, 64, 67, 60, 63,
  ];
  notes.forEach((key, i) => {
    const first = Math.round(
      (0.3 + offset + i * 0.7 + (i >= 3 && i < 7 ? delay : 0)) * rate,
    );
    const hz = 440 * 2 ** ((key + (i >= 10 && i < 13 ? shift : 0) - 69) / 12);
    for (let j = 0; j < 0.42 * rate; j++) {
      result[first + j] =
        gain *
        Math.sin((Math.PI * j) / (0.42 * rate)) *
        Math.sin((2 * Math.PI * hz * j) / rate);
    }
  });
  return result;
}
test("relative onset and pitch follow the signal, including reversed takes", async () => {
  const guide = line(),
    take = line({ delay: 0.17, shift: -2, offset: 0.12, gain: 0.4 });
  for (const sign of [1, -1]) {
    const found = await compareTakes(
      ...(sign === 1 ? [take, guide] : [guide, take]),
    );
    assert.equal(found?.length, 2);
    const [timing, pitch] = found;
    assert.equal(timing.kind, "timing");
    assert.ok(Math.abs(sign * timing.delta - 170) <= 20);
    assert.equal(timing.count, 4);
    assert.equal(pitch.kind, "pitch");
    assert.equal(pitch.count, 3);
    assert.equal(pitch.delta, -2 * sign);
    assert.deepEqual(readDifferences(JSON.stringify(found), 12), found);
  }
});
test("gain, leading silence and identical performances do not cause flags", async () => {
  const guide = line();
  assert.deepEqual(await compareTakes(guide, guide), []);
  assert.deepEqual(
    await compareTakes(line({ gain: 0.5, offset: 0.17 }), guide),
    [],
  );
  assert.equal(await compareTakes(guide, new Float32Array(guide.length)), null);
});
test("only bounded clip-relative evidence reaches the prompt and report", () => {
  const timing = { kind: "timing", second: 1, until: 4, delta: -180, count: 4 };
  const pitch = { kind: "pitch", second: 8, until: 11, delta: 1, count: 3 };
  for (const bad of [
    [{ ...pitch, until: 14 }],
    [{ ...timing, second: -1 }],
    [{ ...timing, delta: 0 }],
    [{ ...pitch, delta: 5 }],
    [{ ...pitch, name: "private" }],
    [pitch, pitch],
    [],
  ])
    assert.equal(readDifferences(JSON.stringify(bad), 12), null);
  const data = [timing, pitch];
  const req = analysisRequest(
    Buffer.of(0),
    "audio/pcm",
    12,
    "band",
    "Korean",
    data,
  );
  assert.match(req.instructions, /180 ms early/);
  assert.match(req.instructions, /1 semitone.*higher/);
  assert.equal(req.text.format.schema.properties.moments.minItems, 2);
  const response = (items) => ({
    status: "completed",
    output: [
      {
        type: "message",
        content: [
          {
            type: "output_text",
            text: JSON.stringify({
              moments: items.map((d) => ({
                second: d.second,
                heard: "issue",
                tryNext: "action",
              })),
              drill: "practice",
              check: "listen",
              limitation: "",
              strength: "",
            }),
          },
        ],
      },
    ],
  });
  assert.ok(readFeedback(response(data), 12, data));
  assert.equal(readFeedback(response([pitch, timing]), 12, data), null);
  assert.equal(readFeedback(response([pitch]), 12, data), null);
});
