"use client";
import { useState } from "react";
import { ExternalLink, Play } from "lucide-react";
import { youtubeId } from "@/lib/listening";

export function Listen({ url, title }: { url: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const video = youtubeId(url);
  const audio = /\.(mp3|m4a|ogg|wav|aac|webm)$/i.test(new URL(url).pathname);
  return (
    <section aria-label="Listen to this song" className="songListen">
      <div className="actions">
        {(video || audio) && (
          <button
            className="outline"
            aria-expanded={open}
            onClick={() => {
              setFailed(false);
              setOpen(!open);
            }}
          >
            <Play />
            {open ? "Close player" : "Listen"}
          </button>
        )}
        <a
          className="textBtn"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {video ? "Open YouTube" : "Open listening link"}{" "}
          <ExternalLink size={16} />
        </a>
      </div>
      {open && audio && !video && (
        <audio
          controls
          autoPlay
          src={url}
          aria-label={"Listen to " + title}
          onError={() => setFailed(true)}
        />
      )}
      {open && failed && (
        <p role="status">
          Couldn’t play this track here. Use the listening link to open it
          separately.
        </p>
      )}
      {open && video && (
        <iframe
          className="youtubePlayer"
          src={
            "https://www.youtube-nocookie.com/embed/" +
            video +
            "?playsinline=1&autoplay=1"
          }
          title={"Listen to " + title}
          referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
        />
      )}
    </section>
  );
}
