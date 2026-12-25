// The same sample clock drives the meter, excerpt upload and playback cues.
export const sampleRate = 16_000;
export const maxReviewBytes = 4_000_000;
export const maxTakeBytes = 20 * 1024 * 1024;
export const maxClipSeconds = 120;
export const minSeconds = 5;
export const focuses = {
  band: "Whole band",
  groove: "Groove & timing",
  balance: "Dynamics & balance",
  transitions: "Entrances & endings",
  vocals: "Vocal blend",
} as const;

export type Focus = keyof typeof focuses;
export type Language = "English" | "Korean";
export type Feedback = {
  strength: string;
  moments: { second: number; heard: string; tryNext: string }[];
  drill: string;
  check: string;
  limitation: string;
};
export type Review = {
  differences?: import("./compare-takes").Difference[];
  start: number;
  end: number;
  focus: Focus;
  language: Language;
  feedback: Feedback;
};

export function clock(seconds: number) {
  const n = Math.max(0, Math.floor(seconds));
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}

// Autocorrelation of positive energy changes in 10 ms frames. Suppress
// indeterminate pulses rather than scoring the band on an inferred downbeat.
function pulse(envelope: number[]) {
  if (envelope.length < 800) return null;
  const onsets = envelope.map((v, i) =>
    Math.max(0, v - (envelope[i - 1] ?? v)),
  );
  const mean = onsets.reduce((a, b) => a + b, 0) / onsets.length;
  if (!mean || onsets.filter((x) => x > 3 * mean).length < 8) return null;
  let best = 0,
    period = 0;
  for (let lag = 33; lag <= 100; lag++) {
    let sum = 0,
      left = 0,
      right = 0;
    for (let i = lag; i < onsets.length; i++) {
      const x = onsets[i] - mean,
        y = onsets[i - lag] - mean;
      left += x * x;
      right += y * y;
      sum += x * y;
    }
    const similarity = sum / Math.sqrt(left * right);
    if (similarity > best + 0.015) {
      best = similarity;
      period = lag;
    }
  }
  return best >= 0.32 ? Math.round(6000 / period) : null;
}

export function measure(samples: Float32Array) {
  const energy: number[] = [];
  const frame = sampleRate / 100;
  for (let start = 0; start + frame <= samples.length; start += frame) {
    let sum = 0;
    for (let i = start; i < start + frame; i++) sum += samples[i] ** 2;
    energy.push(sum / frame);
  }
  const rms = (values: number[]) =>
    Math.sqrt(values.reduce((a, b) => a + b, 0) / values.length);
  const level = energy.map(Math.sqrt);
  const seconds: number[] = [];
  for (let i = 0; i + 100 <= energy.length; i += 100)
    seconds.push(rms(energy.slice(i, i + 100)));
  const peak = Math.max(0, ...seconds);
  const quiet = peak < 0.0001;
  const bars = Array.from({ length: 80 }, (_, i) => {
    const start = Math.floor((i * energy.length) / 80);
    const end = Math.max(start + 1, Math.floor(((i + 1) * energy.length) / 80));
    const value = rms(energy.slice(start, end));
    return quiet ? 0 : Math.min(1, Math.sqrt(value / peak));
  });
  // Compare adjacent two-second blocks above the noise floor. Ignore
  // leading/trailing near-silence and isolated impact peaks.
  let change: { second: number; db: number } | null = null;
  for (let i = 2; i + 1 < seconds.length; i++) {
    const before = (seconds[i - 2] + seconds[i - 1]) / 2;
    const after = (seconds[i] + seconds[i + 1]) / 2;
    if (Math.min(before, after) <= peak * 0.035) continue;
    const db = Math.round(20 * Math.log10(after / before));
    if (Math.abs(db) >= 4 && Math.abs(db) > Math.abs(change?.db ?? 0))
      change = { second: i, db };
  }
  return {
    bars,
    quiet,
    bpm: quiet ? null : pulse(level),
    change: quiet ? null : change,
    loudest: seconds.indexOf(peak),
  };
}

export function pcmClip(samples: Float32Array, start: number, end: number) {
  const clip = samples.subarray(
    Math.round(start * sampleRate),
    Math.round(end * sampleRate),
  );
  const data = new DataView(new ArrayBuffer(clip.length * 2));
  for (let i = 0; i < clip.length; i++)
    data.setInt16(
      i * 2,
      Math.max(-32768, Math.min(32767, Math.round(clip[i] * 32768))),
      true,
    );
  return data.buffer;
}

// MediaRecorder WebM often has no seek table. Use a seekable preview so
// a timestamp always lands on the same samples the analysis used.
export function previewWave(samples: Float32Array) {
  const pcm = pcmClip(samples, 0, samples.length / sampleRate);
  const header = new DataView(new ArrayBuffer(44));
  const tag = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++)
      header.setUint8(offset + i, value.charCodeAt(i));
  };
  tag(0, "RIFF");
  header.setUint32(4, 36 + pcm.byteLength, true);
  tag(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  tag(36, "data");
  header.setUint32(40, pcm.byteLength, true);
  return new Blob([header.buffer, pcm], { type: "audio/wav" });
}

export async function decodeTake(blob: Blob) {
  if (blob.size > maxTakeBytes)
    throw Error(
      "This take is over 20 MB. Record a shorter passage to review it here.",
    );
  const context = new OfflineAudioContext(1, 1, sampleRate);
  const decoded = await context
    .decodeAudioData(await blob.arrayBuffer())
    .catch(() => {
      throw Error(
        "This browser could not decode the recording. Try the device that made it.",
      );
    });
  if (decoded.duration < minSeconds)
    throw Error("Record at least 5 seconds of music for a review.");
  if (decoded.duration > 900)
    throw Error(
      "This take is over 15 minutes. Record a shorter passage to review it here.",
    );
  const samples = decoded.getChannelData(0);
  for (let channel = 1; channel < decoded.numberOfChannels; channel++) {
    const other = decoded.getChannelData(channel);
    for (let i = 0; i < samples.length; i++) samples[i] += other[i];
  }
  if (decoded.numberOfChannels > 1) {
    for (let i = 0; i < samples.length; i++)
      samples[i] /= decoded.numberOfChannels;
  }
  const duration = samples.length / sampleRate;
  return {
    blob,
    samples,
    duration,
    meter: measure(samples),
    whole:
      duration <= maxClipSeconds ||
      (duration <= 600 && blob.size <= maxReviewBytes),
  };
}
export type TakeAudio = Awaited<ReturnType<typeof decodeTake>>;
