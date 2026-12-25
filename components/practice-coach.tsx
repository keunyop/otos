import { useEffect, useRef, useState } from "react";
import { Check, Copy, Repeat2, Sparkles } from "lucide-react";
import {
  clock,
  focuses,
  maxClipSeconds,
  pcmClip,
  type TakeAudio,
  type Review,
  type Focus,
  type Language,
} from "@/lib/practice";
import { readReview, saveReview, type Take } from "@/lib/takes";
import {
  ReferenceComparison,
  describeDifference,
  type Comparison,
} from "./reference-comparison";
import { useSession } from "./session";
import { message } from "./client";
import styles from "./practice.module.css";

type Options = {
  takes: Take[];
  audio: TakeAudio;
  id: string;
  quiet: boolean;
  start: number;
  end: number;
  listen: (second: number) => void;
};

export function Coach(props: Options) {
  const { user, run } = useSession();
  return (
    <section className={styles.coach} aria-label="AI feedback">
      <h3>
        <Sparkles size={18} /> AI feedback
      </h3>
      {user ? (
        <MemberReview key={user.id} {...props} member={user.id} />
      ) : (
        <button className="outline" onClick={() => run()}>
          Sign in for AI feedback
        </button>
      )}
    </section>
  );
}

function MemberReview({
  audio,
  takes,
  id,
  quiet,
  start,
  end,
  listen,
  member,
}: Options & { member: string }) {
  const [focus, setFocus] = useState<Focus>("band");
  const [language, setLanguage] = useState<Language>(() =>
    navigator.language.startsWith("ko") ? "Korean" : "English",
  );
  const [review, setReview] = useState<Review>();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [options, setOptions] = useState(false);
  const [measurement, setComparison] = useState<Comparison>(null);
  const checkNotes =
    (focus === "band" || focus === "groove") && end - start <= maxClipSeconds;
  const comparison = checkNotes ? measurement : undefined;
  const request = useRef<AbortController | null>(null);
  const report = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    readReview(id, member)
      .then((r) => {
        if (active && r && r.start >= 0 && r.end <= audio.duration + 0.1) {
          setReview(r);
          setSaved(true);
          setLanguage(r.language);
          setFocus(r.focus);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      request.current?.abort();
    };
  }, [id, member, audio.duration]);

  useEffect(() => {
    if (!loading && review) {
      report.current?.focus({ preventScroll: true });
      report.current?.scrollIntoView({ block: "start" });
    }
  }, [loading, review]);

  async function analyze() {
    if (request.current || busy || quiet || comparison === null) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const raw = end - start <= maxClipSeconds;
      const body = raw ? pcmClip(audio.samples, start, end) : audio.blob;
      const params = new URLSearchParams({
        focus,
        language,
        duration: String(end - start),
      });
      const response = await fetch("/api/recording/review?" + params, {
        method: "POST",
        headers: {
          "Content-Type": raw
            ? "audio/pcm"
            : audio.blob.type.split(";")[0].toLowerCase(),
          ...(comparison
            ? { "X-Practice-Differences": JSON.stringify(comparison) }
            : {}),
        },
        body,
        signal: controller.signal,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.moments)
        throw Error(
          result?.error || "Couldn’t get feedback. Try a shorter passage.",
        );
      const next = {
        start,
        end,
        focus,
        language,
        feedback: result,
        differences: comparison,
      };
      if (controller.signal.aborted) return;
      setReview(next);
      setOptions(false);
      setSaved(false);
      await saveReview(id, member, next)
        .then(() => setSaved(true))
        .catch(() => {});
    } catch (e) {
      if (!controller.signal.aborted) setError(message(e));
    } finally {
      request.current = null;
      setBusy(false);
    }
  }
  async function remove() {
    setError("");
    setBusy(true);
    try {
      await saveReview(id, member, null);
      setReview(undefined);
      setSaved(false);
    } catch {
      setError("Couldn’t clear feedback from this device.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <small>Checking for saved feedback…</small>;
  return (
    <>
      {review && !options && (
        <div tabIndex={-1} ref={report}>
          <Report review={review} listen={listen} />
          <small>
            {saved
              ? "Saved privately on this device."
              : "Only available while this window is open."}
          </small>
          <div className="actions">
            <button
              className="outline"
              disabled={busy}
              onClick={() => {
                setOptions(true);
                setError("");
              }}
            >
              New review
            </button>
            {saved && (
              <button
                className="textBtn danger"
                disabled={busy}
                onClick={remove}
              >
                Clear feedback
              </button>
            )}
          </div>
        </div>
      )}
      {(!review || options) && (
        <>
          <div className={styles.options}>
            <label>
              Focus
              <select
                aria-label="Focus"
                value={focus}
                disabled={busy}
                onChange={(e) => setFocus(e.target.value as Focus)}
              >
                {Object.entries(focuses).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Language
              <select
                aria-label="Language"
                value={language}
                disabled={busy}
                onChange={(e) => setLanguage(e.target.value as Language)}
              >
                <option>English</option>
                <option value="Korean">한국어</option>
              </select>
            </label>
          </div>
          {(focus === "band" || focus === "groove") && (
            <ReferenceComparison
              key={focus + start + "-" + end}
              timingOnly={focus === "groove"}
              takes={takes}
              id={id}
              audio={audio}
              start={start}
              end={end}
              listen={listen}
              ko={language === "Korean"}
              disabled={busy}
              onChange={setComparison}
            />
          )}
          <p className={styles.tip}>
            {language === "Korean"
              ? `밴드의 동의를 받은 뒤 선택한 구간${comparison ? "과 측정값을" : "을"} OpenAI에 보내세요. 피드백은 나만 볼 수 있어요.`
              : `With your band’s permission, send this passage${comparison ? " and measurements" : ""} to OpenAI. Feedback stays private.`}
            {review &&
              (language === "Korean"
                ? " 이전 피드백은 새 결과로 바뀌어요."
                : " This replaces your saved feedback.")}
          </p>
          <button
            className="primary wide"
            disabled={busy || quiet || comparison === null}
            onClick={analyze}
          >
            {busy
              ? "Listening to your take…"
              : `Analyze with AI · ${clock(start)} – ${clock(end)}`}
          </button>
          {busy && (
            <p role="status">
              Keep this window open until the review finishes.
            </p>
          )}
          {review && (
            <button
              className="textBtn"
              disabled={busy}
              onClick={() => {
                setError("");
                setOptions(false);
              }}
            >
              Back to feedback
            </button>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}

function Report({
  review,
  listen,
}: {
  review: Review;
  listen: Options["listen"];
}) {
  const { feedback, start, end, focus, language } = review;
  const [copied, setCopied] = useState<"done" | "error">();
  useEffect(() => setCopied(undefined), [review]);
  const ko = language === "Korean";
  const plan = [
    ...feedback.moments.map(
      (item, i) =>
        clock(start + item.second) +
        "  " +
        (review.differences?.[i]
          ? describeDifference(review.differences[i], ko, start) + " "
          : "") +
        item.tryNext,
    ),
    feedback.drill,
    feedback.check,
  ].join("\n");
  return (
    <div className={styles.report} lang={ko ? "ko" : "en"}>
      <small>
        {focuses[focus]} · {clock(start)} – {clock(end)}
        {review.differences &&
          (review.differences[0]?.withinTake
            ? ko
              ? " · 이 녹음만 분석"
              : " · This recording only"
            : ko
              ? " · 기준 녹음과 비교"
              : " · Compared with reference")}
      </small>
      {feedback.moments.length > 0 && (
        <h4>{ko ? "여기부터 맞춰 보세요" : "Practice these spots"}</h4>
      )}
      {feedback.moments.map((item, i) => {
        const time = clock(start + item.second);
        const difference = review.differences?.[i];
        return (
          <div className={styles.moment} key={i}>
            <button
              className={styles.cue}
              aria-label={ko ? time + " 구간 반복" : "Loop at " + time}
              onClick={() => listen(start + item.second)}
            >
              <Repeat2 size={16} />
              {time}
            </button>
            <div>
              {difference && (
                <small>
                  {!difference.part && (
                    <>
                      {difference.withinTake
                        ? ko
                          ? "추정"
                          : "Estimated"
                        : ko
                          ? "기기 측정"
                          : "Measured"}{" "}
                      ·{" "}
                    </>
                  )}
                  {describeDifference(difference, ko, start)}
                </small>
              )}
              <p>{item.heard}</p>
              <strong>{item.tryNext}</strong>
            </div>
          </div>
        );
      })}
      {feedback.limitation && (
        <p className={styles.tip}>{feedback.limitation}</p>
      )}
      <div className={styles.plan}>
        <h4>{ko ? "다음 연습" : "Next practice"}</h4>
        <p>{feedback.drill}</p>
        <p>
          <strong>{ko ? "확인할 점" : "Listen for"}</strong> {feedback.check}
        </p>
        <button
          className="textBtn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(plan);
              setCopied("done");
            } catch {
              setCopied("error");
            }
          }}
        >
          {copied === "done" ? <Check /> : <Copy />}
          {copied === "done"
            ? ko
              ? "복사됨"
              : "Copied"
            : ko
              ? "연습 계획 복사"
              : "Copy practice plan"}
        </button>
        {copied === "error" && (
          <textarea
            readOnly
            value={plan}
            aria-label="Practice plan"
            onFocus={(e) => e.target.select()}
          />
        )}
      </div>
      {feedback.strength && (
        <p>
          <strong>{ko ? "잘한 점" : "Keep doing"}</strong> {feedback.strength}
        </p>
      )}
    </div>
  );
}
