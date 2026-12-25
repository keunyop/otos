import { test } from "node:test";
import assert from "node:assert/strict";
import { compareTakes } from "../lib/compare-takes.ts";
import {
  analysisRequest,
  readFeedback,
  readDifferences,
} from "../lib/practice-ai.ts";

const rate = 16000;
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
