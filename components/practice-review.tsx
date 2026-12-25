"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AudioLines, Pause, Repeat2 } from "lucide-react";
import { Modal } from "./session";
import { message } from "./client";
import {
  clock,
  decodeTake,
  maxClipSeconds,
  measure,
  previewWave,
  sampleRate,
  type TakeAudio,
} from "@/lib/practice";
import { Coach } from "./practice-coach";
import type { Take } from "@/lib/takes";
import { ReferenceComparison } from "./reference-comparison";
import styles from "./practice.module.css";

type Recording = {
  takes: Take[];
  id: string;
  title: string;
  blob?: Blob;
  aiReady: boolean;
};

export function TakePlayer({
  children,
  src,
  ...recording
}: Recording & { children: ReactNode; src: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <audio
        ref={audio}
        controls
        preload={recording.blob ? "metadata" : "none"}
        src={src}
        aria-label={
          recording.blob
            ? "Practice recording of " + recording.title
            : "Cloud recording"
        }
      />
      <div className={styles.takeActions}>
        <button
          className="outline"
          aria-haspopup="dialog"
          onClick={() => {
            audio.current?.pause();
            setOpen(true);
          }}
        >
          <AudioLines />
          Review
        </button>
        {children}
      </div>
      {open && (
        <Modal
          title="Practice review"
          className={styles.dialog}
          close={() => setOpen(false)}
        >
          <ReviewLoader {...recording} />
        </Modal>
      )}
    </>
  );
}

async function loadRecording(id: string, signal: AbortSignal) {
  const response = await fetch("/api/recording/" + id + "?review=1", {
    signal,
  });
  if (!response.ok)
    throw Error(
      response.status === 413
        ? "This take is over 20 MB. Try a shorter recording."
        : "Couldn’t load this band recording. Check your connection and sign-in.",
    );
  return response.blob();
}

function ReviewLoader({ blob, id, title, aiReady, takes }: Recording) {
  const [take, setTake] = useState<{ audio: TakeAudio; src: string }>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (typeof OfflineAudioContext === "undefined") return;
    const controller = new AbortController();
    const { signal } = controller;
    let src = "";
    async function prepare() {
      try {
        const recording = blob ?? (await loadRecording(id, signal));
        if (signal.aborted) return;
        const audio = await decodeTake(recording);
        if (signal.aborted) return;
        src = URL.createObjectURL(previewWave(audio.samples));
        setTake({ audio, src });
      } catch (e) {
        if (!signal.aborted) setError(message(e));
      }
    }
    void prepare();
    return () => {
      controller.abort();
      if (src) URL.revokeObjectURL(src);
    };
  }, [blob, id, retry]);
  if (typeof OfflineAudioContext === "undefined")
    return (
      <p role="alert">
        This browser doesn’t support audio analysis. Try a recent version of
        Chrome or Safari.
      </p>
    );
  if (error)
    return (
      <>
        <p role="alert">{error}</p>
        <button
          className="outline"
          onClick={() => {
            setError("");
            setRetry((n) => n + 1);
          }}
        >
          Try again
        </button>
      </>
    );
  if (!take) return <p role="status">Loading recording…</p>;
  return (
    <ReviewPlayer
      {...take}
      id={id}
      title={title}
      aiReady={aiReady}
      takes={takes}
    />
  );
}

function ReviewPlayer({
  id,
  takes,
  title,
  audio,
  src,
  aiReady,
}: Recording & { audio: TakeAudio; src: string }) {
  const player = useRef<HTMLAudioElement>(null);
  const { duration, whole } = audio;
  const [length, setLength] = useState(whole ? 0 : maxClipSeconds);
  const [offset, setOffset] = useState(0);
  const [loop, setLoop] = useState<{ from: number; to: number } | null>(null);
  const [playError, setPlayError] = useState(false);
  const lastStart = Math.floor(duration - length);
  const start = length ? Math.min(offset, lastStart) : 0;
  const end = length ? start + length : duration;
  const meter = useMemo(
    () =>
      length
        ? measure(audio.samples.subarray(start * sampleRate, end * sampleRate))
        : audio.meter,
    [audio, start, end, length],
  );
  const change = meter.change;
  const cue = start + (change?.second ?? meter.loudest);

  function stop() {
    player.current?.pause();
    setLoop(null);
  }
  function repeat(from: number, to: number) {
    const el = player.current;
    if (!el) return;
    setPlayError(false);
    el.currentTime = from;
    setLoop({ from, to });
    void el.play().catch(() => {
      setLoop(null);
      setPlayError(true);
    });
  }
  function listen(second: number) {
    repeat(Math.max(0, second - 3), Math.min(second + 9, duration));
  }
  function restart() {
    const el = player.current;
    if (!loop || !el) return;
    el.currentTime = loop.from;
    if (el.ended || el.paused)
      void el.play().catch(() => {
        setPlayError(true);
        setLoop(null);
      });
  }
  return (
    <>
      <div className={styles.track}>
        <strong>{title}</strong>
        <span>{clock(duration)}</span>
      </div>
      <div className={styles.wave} aria-hidden="true">
        {audio.meter.bars.map((height, i) => {
          const second = ((i + 0.5) * duration) / audio.meter.bars.length;
          return (
            <i
              key={i}
              data-active={second >= start && second < end}
              style={{ height: Math.max(4, height * 100) + "%" }}
            />
          );
        })}
      </div>
      <audio
        ref={player}
        controls
        preload="auto"
        src={src}
        aria-label="Review playback"
        onPause={(e) => {
          if (!e.currentTarget.ended) setLoop(null);
        }}
        onEnded={restart}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (loop && !el.paused && el.currentTime >= loop.to) restart();
        }}
      />
      {playError && (
        <p role="alert">
          Couldn’t start the loop. Use the audio controls to play this passage.
        </p>
      )}
      {loop && (
        <button className={styles.stop} onClick={stop}>
          <Pause size={16} /> Stop loop · {clock(loop.from)} – {clock(loop.to)}
        </button>
      )}
      {audio.meter.quiet ? (
        <p role="status">
          Almost no sound was captured. Check the microphone and try another
          take.
        </p>
      ) : (
        <>
          {meter.quiet && (
            <p role="status">Almost no sound here. Choose another passage.</p>
          )}
          <div className={styles.selection}>
            <label>
              Passage
              <select
                aria-label="Passage"
                value={length}
                onChange={(e) => {
                  stop();
                  setLength(Number(e.target.value));
                }}
              >
                {whole && <option value={0}>Full recording</option>}
                {[15, 30, 60, maxClipSeconds]
                  .filter((n) => n < duration)
                  .map((n) => (
                    <option key={n} value={n}>
                      {n} seconds
                    </option>
                  ))}
              </select>
            </label>
            <button className="outline" onClick={() => repeat(start, end)}>
              <Repeat2 />
              Loop
            </button>
          </div>
          {length > 0 && (
            <label className={styles.range}>
              <span>Start at {clock(start)}</span>
              <small>Ends at {clock(end)}</small>
              <input
                type="range"
                min="0"
                max={lastStart}
                step="1"
                value={start}
                aria-valuetext={clock(start)}
                onChange={(e) => {
                  stop();
                  setOffset(Number(e.target.value));
                }}
              />
            </label>
          )}
          {!whole && (
            <p className={styles.tip}>
              For this long take, choose up to two minutes at a time.
            </p>
          )}
          {!meter.quiet && (
            <details className={styles.levels} open={!aiReady}>
              <summary>Tempo &amp; volume</summary>
              <div className={styles.meter}>
                <div>
                  <small>Estimated tempo</small>
                  <strong>
                    {meter.bpm ? "≈ " + meter.bpm + " BPM" : "Unclear"}
                  </strong>
                </div>
                <div>
                  <small>
                    {change ? "Biggest volume change" : "Loudest point"}
                  </small>
                  <button className={styles.cue} onClick={() => listen(cue)}>
                    <Repeat2 size={16} />
                    {clock(cue)}
                    {change && ` · ${change.db > 0 ? "+" : ""}${change.db} dB`}
                  </button>
                </div>
              </div>
            </details>
          )}
          {aiReady ? (
            <Coach
              audio={audio}
              takes={takes}
              id={id}
              quiet={meter.quiet}
              start={start}
              end={end}
              listen={listen}
            />
          ) : (
            !meter.quiet && (
              <ReferenceComparison
                key={start + "-" + end}
                takes={takes}
                id={id}
                audio={audio}
                start={start}
                end={end}
                listen={listen}
              />
            )
          )}
        </>
      )}
    </>
  );
}
