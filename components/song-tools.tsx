"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Send, Heart, ZoomIn, ZoomOut, Maximize2 } from "lucide-react";
import { useSession, Modal } from "./session";
import { DeleteButton } from "./set-actions";
import { action, message } from "./client";
import type { Song, Note } from "@/lib/types";
export function Sheets({ song }: { song: Song }) {
  const [index, setIndex] = useState<number | null>(null),
    [zoom, setZoom] = useState(1);
  return (
    <section aria-label="Sheet music">
      {song.pages.length === 0 ? (
        <p className="emptySmall">No sheet music attached.</p>
      ) : (
        song.pages.map((id, i) => (
          <figure key={id}>
            <figcaption>
              <span>
                Page {i + 1} of {song.pages.length}
              </span>
              <button
                className="textBtn"
                onClick={() => {
                  setIndex(i);
                  setZoom(1);
                }}
              >
                <Maximize2 size={16} />
                Enlarge
              </button>
            </figcaption>
            <button
              className="sheetButton"
              aria-label={"Enlarge page " + (i + 1)}
              onClick={() => {
                setIndex(i);
                setZoom(1);
              }}
            >
              <img
                alt={song.title + ", sheet music page " + (i + 1)}
                src={"/api/sheet/" + id}
                loading={i ? "lazy" : "eager"}
              />
            </button>
          </figure>
        ))
      )}
      {index !== null && (
        <Modal
          title={"Page " + (index + 1) + " of " + song.pages.length}
          close={() => setIndex(null)}
        >
          <div className="viewer">
            <img
              style={{ width: zoom * 100 + "%" }}
              src={"/api/sheet/" + song.pages[index]}
              alt={song.title + ", page " + (index + 1)}
            />
          </div>
          <div className="viewerTools">
            <button
              className="outline"
              disabled={!index}
              onClick={() => {
                setIndex(index - 1);
                setZoom(1);
              }}
            >
              Previous
            </button>
            <button
              className="icon"
              aria-label="Zoom out"
              disabled={zoom === 1}
              onClick={() => setZoom(zoom - 0.5)}
            >
              <ZoomOut />
            </button>
            <button
              className="icon"
              aria-label="Zoom in"
              disabled={zoom === 3}
              onClick={() => setZoom(zoom + 0.5)}
            >
              <ZoomIn />
            </button>
            <button
              className="outline"
              disabled={index === song.pages.length - 1}
              onClick={() => {
                setIndex(index + 1);
                setZoom(1);
              }}
            >
              Next
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
export function Discussion({
  set,
  song,
  notes,
  owner,
}: {
  set: string;
  song: Song;
  notes: Note[];
  owner: string;
}) {
  const { user, run } = useSession(),
    [body, setBody] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    router = useRouter(),
    commentId = useRef("");
  async function change(name: string, data: object) {
    setBusy(true);
    setError("");
    try {
      await action(name, { set, song: song.id, ...data });
      if (name === "comment") {
        setBody("");
        commentId.current = "";
      }
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="discussion">
      <button
        aria-pressed={song.liked}
        className="outline"
        disabled={busy}
        onClick={() => run(() => change("like", { liked: !song.liked }))}
      >
        <Heart fill={song.liked ? "currentColor" : "none"} />
        {song.liked ? "Unlike" : "Like"} · {song.likes}
      </button>
      <h2>
        Comments <span className="count">{notes.length}</span>
      </h2>
      {notes.map((n) => (
        <article key={n.id} className="note">
          <strong>{n.name}</strong>
          <p>{n.body}</p>
          {(user?.id === n.author || user?.id === owner) && (
            <DeleteButton
              what="comment"
              data={{ set, song: song.id, id: n.id }}
            />
          )}
        </article>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => {
            commentId.current ||= crypto.randomUUID();
            change("comment", { body, id: commentId.current });
          });
        }}
      >
        <label>
          <textarea
            aria-label="Comment"
            placeholder="Write a comment…"
            required
            maxLength={2000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={2}
          />
        </label>
        <button className="primary" aria-label="Post comment" disabled={busy}>
          <Send size={18} />
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
