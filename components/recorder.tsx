"use client";
import { useEffect, useRef, useState } from "react";
import { UploadTake, CloudTakes, type CloudTake } from "./cloud-recordings";
import { Mic, Square } from "lucide-react";
import { takesFor, writeTake, type Take } from "@/lib/takes";
import { TakePlayer } from "./practice-review";
import { useSession } from "./session";

function Recording({
  aiReady,
  saved,
  take,
  title,
  remove,
}: {
  aiReady: boolean;
  saved: boolean;
  take: Take;
  title: string;
  remove: () => void;
}) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(take.audio);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [take.audio]);
  const ext = take.audio.type.includes("mp4")
    ? "m4a"
    : take.audio.type.includes("ogg")
      ? "ogg"
      : "webm";
  return (
    <li>
      <strong>
        {new Intl.DateTimeFormat("en-CA", {
          dateStyle: "medium",
          timeStyle: "medium",
        }).format(take.time)}
      </strong>
      {src && (
        <TakePlayer
          id={take.id}
          title={title}
          blob={take.audio}
          src={src}
          aiReady={aiReady}
        >
          <UploadTake take={take} saved={saved} />
          <a
            className="outline"
            href={src}
            download={title + "-" + take.time + "." + ext}
          >
            Download audio
          </a>
          <button
            className="textBtn danger"
            onClick={() => {
              if (window.confirm("Delete this recording from this device?"))
                remove();
            }}
          >
            Delete recording
          </button>
        </TakePlayer>
      )}
    </li>
  );
}

export function Recorder({
  aiReady,
  song,
  title,
  cloud,
}: {
  aiReady: boolean;
  song: string;
  title: string;
  cloud: CloudTake[];
}) {
  const { user, run } = useSession();
  const [takes, setTakes] = useState<Take[]>([]),
    [error, setError] = useState(""),
    [phase, setPhase] = useState<"idle" | "asking" | "recording" | "saving">(
      "idle",
    );
  const [seconds, setSeconds] = useState(0);
  const live = useRef(false),
    rec = useRef<MediaRecorder | null>(null),
    busy = useRef(false);
  useEffect(() => {
    live.current = true;
    let cancelled = false;
    takesFor(song)
      .then((saved) => {
        if (!cancelled)
          setTakes((current) => [
            ...current,
            ...saved.filter((t) => !current.some((c) => c.id === t.id)),
          ]);
      })
      .catch(() => {
        if (!cancelled)
          setError(
            "Browser storage is unavailable. Download your takes before leaving.",
          );
      });
    return () => {
      cancelled = true;
      live.current = false;
      if (rec.current?.state === "recording") rec.current.stop();
    };
  }, [song]);
  useEffect(() => {
    if (phase !== "recording") return;
    const started = Date.now(),
      timer = setInterval(
        () => setSeconds(Math.floor((Date.now() - started) / 1000)),
        500,
      );
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      clearInterval(timer);
      window.removeEventListener("beforeunload", warn);
    };
  }, [phase]);
  async function start() {
    if (busy.current) return;
    setError("");
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError(
        "This browser cannot record audio. Open this song in Safari or Chrome.",
      );
      return;
    }
    busy.current = true;
    setPhase("asking");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const tracks = stream.getTracks();
      if (!live.current) {
        tracks.forEach((t) => t.stop());
        return;
      }
      const recorder = new MediaRecorder(stream),
        chunks: Blob[] = [];
      rec.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onerror = () => {
        if (live.current)
          setError(
            "Recording was interrupted. Play back the captured audio to check it.",
          );
      };
      recorder.onstop = async () => {
        tracks.forEach((t) => t.stop());
        rec.current = null;
        if (live.current) setPhase("saving");
        try {
          const audio = new Blob(chunks, {
            type: chunks[0]?.type || recorder.mimeType,
          });
          if (!audio.size) {
            if (live.current)
              setError(
                "No audio was captured. Check your microphone and try again.",
              );
            return;
          }
          const take = {
            id: crypto.randomUUID(),
            song,
            time: Date.now(),
            audio,
          };
          if (live.current) setTakes((prev) => [take, ...prev]);
          await writeTake(take);
        } catch {
          if (live.current)
            setError(
              "Could not save on this device. Download the recording before leaving.",
            );
        } finally {
          busy.current = false;
          if (live.current) setPhase("idle");
        }
      };
      recorder.start(1000);
      setSeconds(0);
      setPhase("recording");
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop());
      busy.current = false;
      if (live.current) {
        setPhase("idle");
        setError(
          (e as Error).name === "NotAllowedError"
            ? "Allow microphone access in your browser settings to record practice."
            : "Could not start recording. Check your microphone and try again.",
        );
      }
    }
  }
  async function remove(id: string) {
    try {
      await writeTake(id);
      setTakes((list) => list.filter((t) => t.id !== id));
    } catch {
      setError("Could not delete this recording. Try again.");
    }
  }
  return (
    <section className="rehearsal" id="practice">
      <h2>Practice recordings</h2>
      <p>
        Record on this device, then analyze a take to check the pulse, listen
        for changes and loop a passage. {aiReady && "AI feedback is optional."}
      </p>

      {phase === "recording" ? (
        <button
          className="destructive"
          onClick={() => {
            if (rec.current?.state === "recording") {
              setPhase("saving");
              rec.current.stop();
            }
          }}
        >
          <Square size={18} />
          Stop recording · {Math.floor(seconds / 60)}:
          {String(seconds % 60).padStart(2, "0")}
        </button>
      ) : (
        <button className="outline" disabled={phase !== "idle"} onClick={start}>
          <Mic />
          {phase === "asking"
            ? "Waiting for microphone…"
            : phase === "saving"
              ? "Saving recording…"
              : "Record"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      <ul>
        {[...takes]
          .sort((a, b) => b.time - a.time)
          .map((t) => (
            <Recording
              key={t.id}
              aiReady={aiReady}
              saved={cloud.some((c) => c.id === t.id)}
              take={t}
              title={title}
              remove={() => remove(t.id)}
            />
          ))}
      </ul>
      {user ? (
        <CloudTakes song={song} title={title} takes={cloud} aiReady={aiReady} />
      ) : (
        <button className="textBtn" onClick={() => run()}>
          Sign in for band recordings
        </button>
      )}
    </section>
  );
}
