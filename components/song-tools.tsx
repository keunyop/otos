"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Send, ZoomIn, ZoomOut, Maximize2 } from "lucide-react";
import { useSession, Modal } from "./session";
import { useSheetSwipe } from "./sheet-swipe";
import { LikeButton } from "./like-button";
import { DeleteButton } from "./set-actions";
import { action, message } from "./client";
import type { Song, Note } from "@/lib/types";
export function Sheets({
  song,
  previousSong,
  nextSong,
  entry,
}: {
  song: Pick<Song, "title" | "pages" | "page_sizes">;
  previousSong?: string;
  nextSong?: string;
  entry?: string;
}) {
  const section = useRef<HTMLElement>(null);
  const firstPage = entry?.endsWith("-last") ? song.pages.length - 1 : 0;
  const [index, setIndex] = useState<number | null>(
    song.pages.length && entry?.startsWith("full-") ? firstPage : null,
  );
  const [zoom, setZoom] = useState(1);
  const router = useRouter();
  function scrollToPage(page: number) {
    section.current
      ?.querySelector(`figure[data-page="${page}"]`)
      ?.scrollIntoView({ block: "start" });
  }
  useEffect(() => {
    if (entry === "inline-last" || entry === "inline-first")
      scrollToPage(firstPage);
  }, [entry, firstPage]);
  function turn(from: number, direction: -1 | 1) {
    const to = from + direction;
    if (to >= 0 && to < song.pages.length) {
      if (index === null) scrollToPage(to);
      else {
        setIndex(to);
        setZoom(1);
      }
      return;
    }
    const href = direction > 0 ? nextSong : previousSong;
    if (href)
      router.push(
        href +
          "?reader=" +
          (index === null ? "inline" : "full") +
          (direction > 0 ? "-first" : "-last"),
      );
  }
  useSheetSwipe(section, index === null || zoom === 1, (direction, target) => {
    const figures = Array.from(
      section.current?.querySelectorAll("figure") ?? [],
    );
    const touched = target.closest("figure");
    const visible = figures.findIndex(
      (f) => f.getBoundingClientRect().bottom > innerHeight * 0.45,
    );
    const from =
      index ??
      (touched
        ? figures.indexOf(touched)
        : visible < 0
          ? Math.max(0, figures.length - 1)
          : visible);
    turn(from, direction);
  });
  return (
    <section aria-label="Sheet music" ref={section}>
      {song.pages.length === 0 ? (
        <p className="emptySmall">No sheet music attached.</p>
      ) : (
        song.pages.map((id, i) => (
          <figure key={id} data-page={i}>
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
                width={song.page_sizes?.[id]?.[0]}
                height={song.page_sizes?.[id]?.[1]}
                loading={i ? "lazy" : "eager"}
              />
            </button>
          </figure>
        ))
      )}
      {index !== null && (
        <Modal
          title={"Page " + (index + 1) + " of " + song.pages.length}
          close={() => {
            setIndex(null);
            requestAnimationFrame(() => scrollToPage(index));
          }}
        >
          <div className="viewer" key={index}>
            <img
              style={{ width: zoom * 100 + "%" }}
              src={"/api/sheet/" + song.pages[index]}
              alt={song.title + ", page " + (index + 1)}
            />
          </div>
          <div className="viewerTools">
            <button
              className="outline"
              disabled={!index && !previousSong}
              aria-label={
                !index && previousSong ? "Previous song" : "Previous page"
              }
              onClick={() => turn(index, -1)}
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
              disabled={index === song.pages.length - 1 && !nextSong}
              aria-label={
                index === song.pages.length - 1 && nextSong
                  ? "Next song"
                  : "Next page"
              }
              onClick={() => turn(index, 1)}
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
      <LikeButton id={song.library_id} likes={song.likes} liked={song.liked} />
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
        className="commentComposer"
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
