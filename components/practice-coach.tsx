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
import { readReview, saveReview } from "@/lib/takes";
import { useSession } from "./session";
import { message } from "./client";
import styles from "./practice.module.css";

type Options = {
  audio: TakeAudio;
  id: string;
  aiReady: boolean;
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
      ) : props.aiReady ? (
        <button className="outline" onClick={() => run()}>
          Sign in for AI feedback
        </button>
      ) : (
        <Offline />
      )}
    </section>
  );
}

function Offline() {
  return (
    <p className={styles.tip}>
      AI feedback isn’t connected yet. The pulse, levels and practice loops work
      on this device.
    </p>
  );
}

function MemberReview({
  audio,
  id,
  aiReady,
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
    if (request.current || busy || quiet) return;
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
        },
        body,
        signal: controller.signal,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.moments)
        throw Error(
          result?.error || "Couldn’t get feedback. Try a shorter passage.",
        );
      const next = { start, end, focus, language, feedback: result };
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
      {review && (
        <div tabIndex={-1} ref={report}>
          <Report review={review} listen={listen} />
          <small>
            {saved
              ? "Latest feedback saved on this device for your account."
              : "This report is only available while this window is open."}
          </small>
          <div className="actions">
            {aiReady && (
              <button
                className="outline"
                disabled={busy}
                aria-expanded={options}
                onClick={() => setOptions(!options)}
              >
                {options ? "Cancel" : "New review"}
              </button>
            )}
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
      {!aiReady ? (
        <Offline />
      ) : (
        (!review || options) && (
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
            <p className={styles.tip}>
              This sends the selected audio to OpenAI. Only send it with the
              band’s permission.{" "}
              {review && "A new report replaces the one on this device."}
            </p>
            <button
              className="primary wide"
              disabled={busy || quiet}
              onClick={analyze}
            >
              {busy
                ? "Listening to your take…"
                : `Analyze with AI · ${clock(start)} – ${clock(end)}`}
            </button>
            {busy && (
              <p role="status">
                Keep this window open for feedback. Closing it cancels the
                request.
              </p>
            )}
          </>
        )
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
  const plan = [feedback.drill, feedback.check].join("\n");
  return (
    <div className={styles.report}>
      <small>
        {focuses[focus]} · {clock(start)} – {clock(end)}
      </small>
      {feedback.strength && (
        <p lang={language === "Korean" ? "ko" : "en"}>{feedback.strength}</p>
      )}
      {feedback.limitation && (
        <p className={styles.tip}>{feedback.limitation}</p>
      )}
      {feedback.moments.length > 0 && (
        <>
          <h4>Listen again</h4>
          <small>
            Times are approximate. Each loop starts up to 3 seconds early.
          </small>
        </>
      )}
      {feedback.moments.map((item, i) => (
        <div className={styles.moment} key={i}>
          <button
            className={styles.cue}
            onClick={() => listen(start + item.second)}
          >
            <Repeat2 size={16} />
            {clock(start + item.second)}
          </button>
          <div lang={language === "Korean" ? "ko" : "en"}>
            <p>{item.heard}</p>
            <strong>{item.tryNext}</strong>
          </div>
        </div>
      ))}
      <div className={styles.plan} lang={language === "Korean" ? "ko" : "en"}>
        <h4>{language === "Korean" ? "다음 합주 연습" : "Next rehearsal"}</h4>
        <p>{feedback.drill}</p>
        <h4>
          {language === "Korean"
            ? "다시 녹음할 때 확인할 점"
            : "Check your next take"}
        </h4>
        <p>{feedback.check}</p>
        <button
          className="textBtn"
          lang="en"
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
          {copied === "done" ? "Plan copied" : "Copy practice plan"}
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
    </div>
  );
}
