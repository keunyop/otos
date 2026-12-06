"use client";
import { useEffect, useRef, useState } from "react";
import { Play, SkipForward, X } from "lucide-react";
import { youtubeId } from "@/lib/listening";
type Track = { id: string; title: string; url: string };
function TrackPlayer({
  track,
  next,
  unavailable,
}: {
  track: Track;
  next: () => void;
  unavailable: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const onFailure = useRef(unavailable);
  onFailure.current = unavailable;
  const onEnd = useRef(next);
  onEnd.current = next;
  const video = youtubeId(track.url);
  useEffect(() => {
    if (!video || !host.current) return;
    const node = document.createElement("div");
    host.current.appendChild(node);
    let disposed = false,
      cleanup = () => {};
    import("youtube-player")
      .then(({ default: create }) => {
        if (disposed) return;
        const player = create(node, {
          videoId: video,
          playerVars: { autoplay: 1, playsinline: 1 },
        });
        player.on("stateChange", (e) => {
          if (!disposed && e.data === 0) onEnd.current();
        });
        player.on("error", () => {
          if (!disposed) onFailure.current();
        });
        cleanup = () => {
          void player.destroy().catch(() => {});
        };
      })
      .catch(() => {
        if (!disposed) onFailure.current();
      });
    return () => {
      disposed = true;
      cleanup();
      node.remove();
    };
  }, [video]);
  return (
    <>
      <div className="queueVideo" ref={host} />
      {!video && (
        <audio
          key={track.url}
          src={track.url}
          controls
          autoPlay
          onEnded={next}
          onError={() => onFailure.current()}
        />
      )}

      <a className="textBtn" href={track.url} target="_blank" rel="noreferrer">
        Open source
      </a>
    </>
  );
}
export function Playlist({
  tracks,
  count,
}: {
  tracks: Track[];
  count: number;
}) {
  const [index, setIndex] = useState(-1);
  const [skipped, setSkipped] = useState<Track | null>(null);
  const track = tracks[index];
  const next = () =>
    setIndex((i) => (i !== index ? i : i + 1 < tracks.length ? i + 1 : -1));
  return (
    <>
      <div className="songOrderTitle">
        <h2 className="sectionTitle">
          Song order <span className="count">{count}</span>
        </h2>
        <button
          className="icon"
          aria-label={track ? "Close playlist" : "Play setlist"}
          disabled={!tracks.length}
          onClick={() => {
            setSkipped(null);
            setIndex(track ? -1 : 0);
          }}
        >
          {track ? <X /> : <Play />}
        </button>
      </div>
      {skipped && (
        <p role="status">
          Skipped “{skipped.title}” because its link could not play here.{" "}
          <a
            className="textBtn"
            href={skipped.url}
            target="_blank"
            rel="noreferrer"
          >
            Open source
          </a>
        </p>
      )}
      {track && (
        <section aria-label="Setlist player">
          <div className="actions">
            <strong>
              {index + 1} / {tracks.length} · {track.title}
            </strong>
            <button className="icon" onClick={next} aria-label="Skip track">
              <SkipForward />
            </button>
          </div>
          <TrackPlayer
            key={track.id}
            track={track}
            next={next}
            unavailable={() => {
              setSkipped(track);
              next();
            }}
          />
        </section>
      )}
    </>
  );
}
