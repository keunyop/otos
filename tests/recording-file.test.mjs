import { test } from "node:test";
import assert from "node:assert/strict";
import {
  recordingBlob,
  recordingType,
  maxRecordingBytes,
} from "../lib/recording-file.ts";

test("import keeps the bytes and uses the upload container despite picker MIME", async () => {
  for (const [header, type] of [
    ["\x1a\x45\xdf\xa3", "audio/webm"],
    ["OggS", "audio/ogg"],
    ["\0\0\0 ftypM4A ", "audio/mp4"],
  ]) {
    const bytes = Buffer.from(header + "sample", "latin1");
    const file = new File([bytes], "take", { type: "video/webm" });
    const audio = await recordingBlob(file);
    assert.equal(audio.type, type);
    assert.equal(recordingType(bytes), type);
    assert.deepEqual(Buffer.from(await audio.arrayBuffer()), bytes);
  }
});

test("import rejects empty, oversized and mislabeled files before playback", async () => {
  await assert.rejects(recordingBlob(new Blob()), /empty/);
  await assert.rejects(
    recordingBlob({ size: maxRecordingBytes + 1 }),
    /256 MB/,
  );
  const invalid = new File(["RIFF1234WAVE"], "fake.m4a", { type: "audio/mp4" });
  await assert.rejects(recordingBlob(invalid), /M4A/);
  assert.equal(recordingType(Buffer.from("Ogg")), null);
});
