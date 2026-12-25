import { test } from "node:test";
import assert from "node:assert/strict";
import {
  measure,
  sampleRate,
  pcmClip,
  previewWave,
  clock,
} from "../lib/practice.ts";
import { analysisRequest, readFeedback } from "../lib/practice-ai.ts";

test("silence and a continuous level produce no tempo claim", () => {
  const samples = new Float32Array(10 * sampleRate);
  const silence = measure(samples);
  assert.equal(silence.quiet, true);
  assert.equal(silence.bpm, null);
  assert.equal(silence.change, null);
  assert.equal(measure(samples.fill(0.1)).bpm, null);
});

test("finds a pulse and the level shift, independent of microphone gain", () => {
  for (const gain of [0.1, 0.8]) {
    const samples = new Float32Array(16 * sampleRate);
    for (let beat = 0; beat < 32; beat++) {
      const start = (beat * sampleRate) / 2;
      samples.fill(gain * (beat < 16 ? 0.25 : 1), start, start + 1600);
    }
    const m = measure(samples);
    assert.equal(m.bpm, 120);
    assert.deepEqual(m.change, { second: 8, db: 12 });
    assert.ok(m.bars.every((b) => b >= 0 && b <= 1));
  }
});

test("a selected clip is bounded little-endian mono audio on the preview clock", async () => {
  const samples = new Float32Array(4 * sampleRate);
  samples.set([-1, 0.5, 1], 2 * sampleRate);
  const clip = Buffer.from(pcmClip(samples, 2, 3));
  assert.equal(clip.length, sampleRate * 2);
  assert.equal(clip.subarray(0, 6).toString("hex"), "00800040ff7f");
  const wav = Buffer.from(await previewWave(samples).arrayBuffer());
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(24), sampleRate);
  assert.deepEqual(
    wav.subarray(44 + sampleRate * 4, 44 + sampleRate * 6),
    clip,
  );
  assert.equal(clock(125.5), "2:05");
});

test("sends audio, selected focus and language with a strict schema and no stored response", () => {
  const req = analysisRequest(
    Buffer.from([12, 35]),
    "audio/pcm",
    21.2,
    "groove",
    "Korean",
  );
  assert.equal(req.store, false);
  assert.match(req.instructions, /Korean/);
  assert.match(req.instructions, /pulse/);
  assert.deepEqual(req.input[0].content[0], {
    type: "input_audio",
    audio_url: "data:audio/pcm;base64,DCM=",
    format: { type: "audio/pcm", sample_rate: sampleRate },
  });
  assert.equal(req.text.format.strict, true);
  const schema = req.text.format.schema.properties;
  assert.equal(schema.moments.maxItems, 2);
  assert.equal(schema.moments.items.properties.tryNext.maxLength, 140);
  assert.equal(
    req.text.format.schema.properties.moments.items.properties.second.maximum,
    21,
  );
  assert.equal(
    analysisRequest(Buffer.of(1), "audio/webm", 200, "band", "English").input[0]
      .content[0].format,
    undefined,
  );
});

test("only accepts usable feedback with timestamps inside the excerpt", () => {
  const moment = {
    second: 9,
    heard: "The ending spreads.",
    tryNext: "Watch for a shared cutoff.",
  };
  const review = {
    strength: "Clear pickup",
    moments: [moment],
    drill: "Count and cut three times.",
    check: "Listen for a single release.",
    limitation: "",
  };
  const result = (data) => ({
    status: "completed",
    output: [
      { type: "reasoning" },
      {
        type: "message",
        content: [{ type: "output_text", text: JSON.stringify(data) }],
      },
    ],
  });
  assert.deepEqual(readFeedback(result(review), 10), review);
  for (const extra of [
    { moments: [moment, moment, moment] },
    { drill: "a".repeat(141) },
    { moments: [{ ...moment, heard: "   " }] },
  ]) {
    assert.equal(readFeedback(result({ ...review, ...extra }), 10), null);
  }
  for (const second of [-1, 1.5, 10, 500]) {
    assert.equal(
      readFeedback(result({ ...review, moments: [{ ...moment, second }] }), 10),
      null,
    );
  }
  assert.equal(
    readFeedback({ ...result(review), status: "incomplete" }, 10),
    null,
  );
  assert.equal(
    readFeedback(
      {
        status: "completed",
        output: [{ type: "message", content: [{ type: "refusal" }] }],
      },
      10,
    ),
    null,
  );
  assert.equal(readFeedback(result({ ...review, check: "" }), 10), null);
  assert.equal(readFeedback(result({ ...review, moments: [] }), 10), null);
  const unclear = {
    ...review,
    strength: "",
    moments: [],
    limitation: "Vocals aren't clear here.",
  };
  assert.deepEqual(readFeedback(result(unclear), 10), unclear);
});
