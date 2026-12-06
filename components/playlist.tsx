"use client";
import { useEffect, useRef, useState } from "react";
import { Play, SkipForward, X } from "lucide-react";
import { youtubeId } from "@/lib/listening";
type Track = { id: string; title: string; url: string };
function TrackPlayer({ track, next }: { track: Track; next: () => void }) {
  const host = useRef<HTMLDivElement>(null),
    [failed, setFailed] = useState(false);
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
          if (!disposed) setFailed(true);
        });
        cleanup = () => {
          void player.destroy().catch(() => {});
        };
      })
      .catch(() => {
        if (!disposed) setFailed(true);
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
          onError={() => setFailed(true)}
        />
      )}
      {failed && (
        <p>This link cannot play here. Open the source or skip this track.</p>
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
  const track = tracks[index];
  const next = () => setIndex((i) => (i + 1 < tracks.length ? i + 1 : -1));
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
          onClick={() => setIndex(track ? -1 : 0)}
        >
          {track ? <X /> : <Play />}
        </button>
      </div>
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
          <TrackPlayer key={track.id} track={track} next={next} />
        </section>
      )}
    </>
  );
}
