import { useEffect, useState } from "react";
import { Repeat2 } from "lucide-react";
import { compareTakes, type Difference } from "@/lib/compare-takes";
import {
  clock,
  decodeTake,
  maxClipSeconds,
  sampleRate,
  type TakeAudio,
} from "@/lib/practice";
import type { Take } from "@/lib/takes";
import styles from "./practice.module.css";

export function describeDifference(d: Difference, ko: boolean) {
  const size = Math.abs(d.delta);
  if (d.kind === "timing") {
    return ko
      ? `음 ${d.count}개가 기준보다 약 ${size / 1000}초 ${d.delta > 0 ? "늦게" : "일찍"} 시작해요.`
      : `${d.count} notes start about ${size} ms ${d.delta > 0 ? "late" : "early"}.`;
  }
  return ko
    ? `음 ${d.count}개가 기준보다 ${size === 1 ? "반음" : "한 음"} ${d.delta > 0 ? "높아요" : "낮아요"}.`
    : `${d.count} notes are ${size} semitone${size === 1 ? "" : "s"} ${d.delta > 0 ? "higher" : "lower"}.`;
}

// undefined = audio only, null = selected but not usable for coaching.
export type Comparison = Difference[] | null | undefined;
export function ReferenceComparison({
  id,
  takes,
  audio,
  start,
  end,
  listen,
  ko = false,
  disabled,
  onChange,
}: {
  id: string;
  takes: Take[];
  audio: TakeAudio;
  start: number;
  end: number;
  listen: (second: number) => void;
  ko?: boolean;
  disabled?: boolean;
  onChange?: (data: Comparison) => void;
}) {
  const choices = takes.filter((t) => t.id !== id);
  const [reference, setReference] = useState<Take>();
  const [result, setResult] = useState<Difference[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!reference) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function run(take: Take) {
      const guide = await decodeTake(take.audio);
      if (signal.aborted) return;
      if (guide.duration + 0.5 < end)
        throw Error("Reference is too short. Choose a shorter passage.");
      const clip = (x: TakeAudio) =>
        x.samples.subarray(
          Math.round(start * sampleRate),
          Math.round(end * sampleRate),
        );
      const found = await compareTakes(clip(audio), clip(guide), signal);
      if (signal.aborted) return;
      if (!found)
        throw Error(
          "Couldn’t match the melody. Use the same key, tempo and starting point.",
        );
      setResult(found);
      onChange?.(found.length ? found : null);
    }
    void run(reference).catch((e) => {
      if (!signal.aborted)
        setError(
          e instanceof Error ? e.message : "Could not compare recordings.",
        );
    });
    return () => controller.abort();
  }, [audio, reference, start, end, onChange]);
  if (!choices.length)
    return (
      <p className={styles.tip}>
        To check timing and pitch, import a reference recording for this song.
      </p>
    );
  if (end - start > maxClipSeconds)
    return (
      <p className={styles.tip}>
        Choose up to 2 minutes to compare timing and pitch.
      </p>
    );
  return (
    <div className={styles.reference}>
      <label>
        Compare timing &amp; pitch
        <select
          aria-label="Reference recording"
          disabled={disabled}
          value={reference?.id ?? ""}
          onChange={(e) => {
            const take = choices.find((t) => t.id === e.target.value);
            setError("");
            setReference(take);
            setResult(undefined);
            onChange?.(take ? null : undefined);
          }}
        >
          <option value="">No reference</option>
          {choices.map((t) => (
            <option key={t.id} value={t.id}>
              {t.fileName || "Recording"} · {new Date(t.time).toLocaleString()}
            </option>
          ))}
        </select>
      </label>
      {reference && (
        <>
          <small>
            {ko
              ? "같은 키와 속도로 같은 지점에서 시작하는 녹음을 선택하세요. 기준 음원은 기기에만 남아요."
              : "Match the key, tempo and starting point. Reference audio stays on this device."}
          </small>
          {error ? (
            <p role="alert">{error}</p>
          ) : !result ? (
            <p role="status">
              {ko
                ? "기기에서 선율을 비교하고 있어요…"
                : "Comparing the melody on this device…"}
            </p>
          ) : result.length ? (
            <div aria-live="polite">
              {result.map((d) => (
                <button
                  className={styles.cue}
                  type="button"
                  key={d.kind}
                  onClick={() => listen(start + d.second)}
                >
                  <Repeat2 size={16} />
                  {clock(start + d.second)}–{clock(start + d.until)}{" "}
                  {describeDifference(d, ko)}
                </button>
              ))}
            </div>
          ) : (
            <p role="status">
              {ko
                ? "반복되는 차이를 찾지 못했어요. 일반 분석은 No reference를 선택하세요."
                : "No consistent difference detected. Select No reference for a general review."}
            </p>
          )}
        </>
      )}
    </div>
  );
}
