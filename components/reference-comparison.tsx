import { useEffect, useState } from "react";
import { Repeat2 } from "lucide-react";
import {
  compareTakes,
  inspectTake,
  type Difference,
} from "@/lib/compare-takes";
import {
  clock,
  decodeTake,
  maxClipSeconds,
  sampleRate,
  type TakeAudio,
} from "@/lib/practice";
import type { Take } from "@/lib/takes";
import styles from "./practice.module.css";

export function describeDifference(d: Difference, ko: boolean, start = 0) {
  const labels = {
    voice: ["보컬", "Vocals"],
    guitar: ["기타", "Guitar"],
    bass: ["베이스", "Bass"],
    keys: ["건반", "Keyboard"],
    drums: ["드럼", "Drums"],
  };
  const part = d.part && labels[d.part]?.[ko ? 0 : 1];
  const detail = describeNotes(d, ko, start);
  if (!part) return detail;
  return ko
    ? `${part}${d.part === "keys" || d.part === "drums" ? "으로" : "로"} 추정 · ${detail}`
    : `Likely ${part.toLowerCase()} · ${detail}`;
}

function describeNotes(d: Difference, ko: boolean, start: number) {
  const size = Math.abs(d.delta);
  const anchors =
    d.part === "drums"
      ? "베이스와 건반"
      : d.part === "keys"
        ? "베이스와 드럼"
        : "건반과 드럼";
  if (d.basis === "ensemble")
    return ko
      ? `${anchors}보다 약 ${size / 1000}초씩 ${d.count}번 ${d.delta > 0 ? "늦게" : "일찍"} 들어와요.`
      : `${d.count} entries are about ${size} ms ${d.delta > 0 ? "late" : "early"} against the other two parts.`;
  if (d.basis === "harmony")
    return ko
      ? `${d.part === "bass" ? "베이스 음이 건반 코드의 기본음보다" : "건반 코드가 베이스 음보다"} ${d.count}번 반음 ${d.delta > 0 ? "높아요" : "낮아요"}.`
      : `${d.count} roots sound a semitone ${d.delta > 0 ? "high" : "low"} against the usual bass and keys pairing.`;
  if (d.basis === "resonance")
    return ko
      ? `드럼을 ${d.count}번 칠 때 평소보다 울림이 ${size === 1 ? "반음" : "한 음"} ${d.delta > 0 ? "높아요" : "낮아요"}.`
      : `${d.count} hits ring ${size} semitone${size === 1 ? "" : "s"} ${d.delta > 0 ? "higher" : "lower"} than similar drum hits.`;
  if (d.basis === "pulse")
    return ko
      ? `음 ${d.count}개가 드럼 박자보다 약 ${size / 1000}초 ${d.delta > 0 ? "늦게" : "일찍"} 들어오는 것 같아요.`
      : `${d.count} notes seem about ${size} ms ${d.delta > 0 ? "late" : "early"} against the percussion.`;
  if (d.basis === "chord")
    return ko
      ? `${d.part ? "음 " + d.count + "개가" : "멜로디의 " + d.count + "개 음이"} 반주 화음보다 반음 ${d.delta > 0 ? "높게" : "낮게"} 들려요.`
      : `${d.count} melody notes seem a semitone ${d.delta > 0 ? "above" : "below"} likely chord tones.`;
  const against = d.withinTake
    ? d.kind === "timing"
      ? "앞뒤 박자보다"
      : `${clock(start + (d.peer ?? 0))}의 같은 선율보다`
    : "기준보다";
  if (d.kind === "timing") {
    return ko
      ? `음 ${d.count}개가 ${against} 약 ${size / 1000}초 ${d.delta > 0 ? "늦게" : "일찍"} 시작해요.`
      : `${d.count} notes start about ${size} ms ${d.delta > 0 ? "late" : "early"}${d.withinTake ? " against the surrounding pulse" : ""}.`;
  }
  return ko
    ? `음 ${d.count}개가 ${against} ${size === 1 ? "반음" : "한 음"} ${d.delta > 0 ? "높아요" : "낮아요"}.`
    : `${d.count} notes are ${size} semitone${size === 1 ? "" : "s"} ${d.delta > 0 ? "higher" : "lower"}${d.peer !== undefined ? " than the phrase at " + clock(start + d.peer) : ""}.`;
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
  timingOnly = false,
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
  timingOnly?: boolean;
  disabled?: boolean;
  onChange?: (data: Comparison) => void;
}) {
  const choices = timingOnly ? [] : takes.filter((t) => t.id !== id);
  const [reference, setReference] = useState<Take>();
  const [result, setResult] = useState<Difference[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (end - start > maxClipSeconds) return;
    const controller = new AbortController();
    const { signal } = controller;
    onChange?.(null);
    async function run(take?: Take) {
      const guide = take ? await decodeTake(take.audio) : undefined;
      if (signal.aborted) return;
      if (guide && guide.duration + 0.5 < end)
        throw Error("Reference is too short. Choose a shorter passage.");
      const clip = (x: TakeAudio) =>
        x.samples.subarray(
          Math.round(start * sampleRate),
          Math.round(end * sampleRate),
        );
      const found = guide
        ? await compareTakes(clip(audio), clip(guide), signal)
        : (await inspectTake(clip(audio), signal)).filter(
            (d) => !timingOnly || d.kind === "timing",
          );
      if (signal.aborted) return;
      if (!found)
        throw Error(
          "Couldn’t match the melody. Use the same key, tempo and starting point.",
        );
      setResult(found);
      onChange?.(found.length ? found : take ? null : undefined);
    }
    void run(reference).catch((e) => {
      if (!signal.aborted && !reference) onChange?.(undefined);
      if (!signal.aborted)
        setError(
          e instanceof Error ? e.message : "Could not compare recordings.",
        );
    });
    return () => controller.abort();
  }, [audio, reference, start, end, onChange, timingOnly]);
  if (end - start > maxClipSeconds)
    return (
      <p className={styles.tip}>
        {ko
          ? "박자와 음정을 살펴볼 구간을 2분 이내로 선택하세요."
          : "Choose up to 2 minutes to check timing and pitch."}
      </p>
    );
  return (
    <div className={styles.reference}>
      {choices.length > 0 && (
        <label>
          {ko ? "박자와 음정" : "Timing & pitch"}
          <select
            aria-label="Reference recording"
            disabled={disabled}
            value={reference?.id ?? ""}
            onChange={(e) => {
              const take = choices.find((t) => t.id === e.target.value);
              setError("");
              setReference(take);
              setResult(undefined);
              onChange?.(null);
            }}
          >
            <option value="">
              {ko ? "이 녹음만 분석" : "This recording only"}
            </option>
            {choices.map((t) => (
              <option key={t.id} value={t.id}>
                {t.fileName || "Recording"} ·{" "}
                {new Date(t.time).toLocaleString()}
              </option>
            ))}
          </select>
        </label>
      )}
      {reference && (
        <small>
          {ko
            ? "같은 키와 속도로 같은 지점에서 시작하는 녹음을 선택하세요. 기준 음원은 기기에만 남아요."
            : "Match the key, tempo and starting point. Reference audio stays on this device."}
        </small>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : !result ? (
        <p role="status">
          {ko
            ? "기기에서 박자와 음정을 확인하고 있어요…"
            : "Checking timing and pitch on this device…"}
        </p>
      ) : result.length ? (
        <div aria-live="polite">
          {result.map((d) => (
            <button
              className={styles.cue}
              type="button"
              key={`${d.part}-${d.kind}`}
              onClick={() => listen(start + d.second)}
            >
              <Repeat2 size={16} />
              {clock(start + d.second)}–{clock(start + d.until)}{" "}
              {describeDifference(d, ko, start)}
            </button>
          ))}
        </div>
      ) : (
        <p role="status">
          {timingOnly
            ? ko
              ? "이 구간에서 뚜렷한 박자 차이를 찾지 못했어요."
              : "No clear timing change stood out."
            : reference
              ? ko
                ? "뚜렷한 차이가 없어요. 일반 피드백을 받으려면 ‘이 녹음만 분석’을 선택하세요."
                : "No consistent difference detected. Select This recording only for a general review."
              : ko
                ? "이 구간에서는 박자나 음정이 달라진 부분을 뚜렷하게 찾지 못했어요."
                : "No clear timing or pitch differences stood out in this passage."}
        </p>
      )}
    </div>
  );
}
