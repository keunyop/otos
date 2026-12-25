"use client";
import { useEffect, useRef, useState } from "react";
import {
  UploadTake,
  RemoveSharedTake,
  type CloudTake,
} from "./cloud-recordings";
import styles from "./practice.module.css";
import {
  Ellipsis,
  FileAudio,
  Mic,
  Square,
  Smartphone,
  Users,
} from "lucide-react";
import { recordingBlob } from "@/lib/recording-file";
import { takesFor, writeTake, type Take } from "@/lib/takes";
import { TakePlayer } from "./practice-review";
import { useSession } from "./session";

// Probe a local object URL without decoding a full rehearsal into memory.
async function checkPlayback(audio: Blob) {
  const player = document.createElement("video");
  const url = URL.createObjectURL(audio);
  let timer: number | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () =>
        reject(
          Error(
            "This browser could not play the recording. Choose another audio file.",
          ),
        );
      timer = window.setTimeout(fail, 15000);
      player.onerror = fail;
      player.onloadedmetadata = () => {
        if (player.videoWidth || player.videoHeight)
          reject(Error("Choose an audio-only recording without video."));
        else resolve();
      };
      player.preload = "metadata";
      player.src = url;
    });
  } finally {
    window.clearTimeout(timer);
    player.onerror = player.onloadedmetadata = null;
    player.removeAttribute("src");
    player.load();
    URL.revokeObjectURL(url);
  }
}

function Recording({
  aiReady,
  takes,
  local,
  shared,
  title,
  song,
  remove,
}: {
  aiReady: boolean;
  takes: Take[];
  title: string;
  song: string;
  remove: (id: string) => void;
} & (
  | { local: Take; shared?: CloudTake }
  | { local?: undefined; shared: CloudTake }
)) {
  const { user } = useSession();
  const [url, setUrl] = useState("");
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!local) return;
    const url = URL.createObjectURL(local.audio);
    setUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [local]);
  const id = local ? local.id : shared.id;
  const src = local ? url : "/api/recording/" + id;
  const ext = local?.audio.type.includes("mp4")
    ? "m4a"
    : local?.audio.type.includes("ogg")
      ? "ogg"
      : "webm";
  const date = local
    ? new Intl.DateTimeFormat("en-CA", {
        dateStyle: "medium",
        timeStyle: "medium",
      }).format(local.time)
    : shared.recordedAt;
  const canRemoveShared = shared && shared.owner === user?.id;
  return (
    <li className={styles.recording}>
      <div className={styles.takeHead}>
        <div>
          <strong>
            {local?.fileName || (shared ? shared.uploader : "Recording")}
          </strong>
          <small>{date}</small>
        </div>
        <span className={shared ? styles.shared : styles.private}>
          {shared ? <Users size={15} /> : <Smartphone size={15} />}
          {shared ? "Shared" : "Device only"}
        </span>
      </div>
      {src && (
        <TakePlayer
          id={id}
          takes={takes}
          title={title}
          blob={local?.audio}
          src={src}
          aiReady={aiReady}
        >
          {local && !shared && <UploadTake take={local} />}
          {(local || canRemoveShared) && (
            <button
              className={"textBtn " + styles.more}
              aria-label="Recording options"
              aria-expanded={more}
              onClick={() => setMore(!more)}
            >
              <Ellipsis />
            </button>
          )}
        </TakePlayer>
      )}
      {more && (
        <div className={styles.manage}>
          {local && (
            <>
              <a
                className="textBtn"
                href={src}
                download={title + "-" + local.time + "." + ext}
              >
                Download audio
              </a>
              <button
                className="textBtn danger"
                onClick={() => {
                  if (
                    confirm(
                      shared
                        ? "Delete this device copy and its local feedback? The band will still have the recording."
                        : "Delete this recording and its feedback from this device?",
                    )
                  ) {
                    setMore(false);
                    remove(id);
                  }
                }}
              >
                Delete from device
              </button>
            </>
          )}
          {canRemoveShared && (
            <RemoveSharedTake song={song} shared={shared} local={!!local} />
          )}
        </div>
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
    [phase, setPhase] = useState<
      "idle" | "asking" | "recording" | "saving" | "importing"
    >("idle");
  const [seconds, setSeconds] = useState(0);
  const picker = useRef<HTMLInputElement>(null);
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
  async function importRecording(file: File) {
    if (busy.current) return;
    busy.current = true;
    setPhase("importing");
    setError("");
    try {
      const audio = await recordingBlob(file);
      await checkPlayback(audio);
      if (!live.current) return;
      const take = {
        id: crypto.randomUUID(),
        song,
        time: Date.now(),
        audio,
        fileName: file.name,
      };
      await writeTake(take);
      if (live.current) setTakes((prev) => [take, ...prev]);
    } catch (e) {
      if (live.current)
        setError(
          e instanceof Error && !(e instanceof DOMException)
            ? e.message
            : "Could not import this recording. Check the file and available device storage.",
        );
    } finally {
      busy.current = false;
      if (live.current) setPhase("idle");
    }
  }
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
  const localById = new Map(takes.map((t) => [t.id, t]));
  const band = user ? cloud : [];
  const sharedIds = new Set(band.map((t) => t.id));
  const personal = takes
    .filter((t) => !sharedIds.has(t.id))
    .sort((a, b) => b.time - a.time);
  return (
    <section className="rehearsal" id="practice">
      <h2>Practice recordings</h2>
      <p>
        Saved on this device until shared.{" "}
        {aiReady && "Choose Review to loop a passage or get AI feedback."}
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
        <div className={styles.capture}>
          <button
            className="primary"
            disabled={phase !== "idle"}
            onClick={start}
          >
            <Mic />
            {phase === "asking"
              ? "Waiting for microphone…"
              : phase === "saving"
                ? "Saving recording…"
                : "Record"}
          </button>
          <input
            hidden
            style={{ display: "none" }}
            type="file"
            ref={picker}
            accept=".m4a,.mp4,.webm,.ogg,.opus,.oga,audio/mp4,audio/ogg,audio/webm"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void importRecording(file);
            }}
          />
          <button
            className="outline"
            disabled={phase !== "idle"}
            onClick={() => picker.current?.click()}
          >
            <FileAudio />
            {phase === "importing" ? "Importing…" : "Import file"}
          </button>
          <small>M4A, WebM, Ogg · 256 MB max · 20 MB for review</small>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <ul aria-label="Recordings">
        {personal.map((local) => (
          <Recording
            key={local.id}
            takes={takes}
            local={local}
            aiReady={aiReady}
            song={song}
            title={title}
            remove={remove}
          />
        ))}
        {band.map((shared) => {
          const local = localById.get(shared.id);
          return (
            <Recording
              key={shared.id}
              takes={takes}
              {...(local ? { local, shared } : { shared })}
              aiReady={aiReady}
              song={song}
              title={title}
              remove={remove}
            />
          );
        })}
      </ul>
      {!user && (
        <button className="textBtn" onClick={() => run()}>
          Sign in for band recordings
        </button>
      )}
    </section>
  );
}
