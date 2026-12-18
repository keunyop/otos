"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Send,
  ZoomIn,
  ZoomOut,
  Maximize2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  SlidersHorizontal,
  Check,
  Files,
  RotateCw,
} from "lucide-react";
import { useSession, Modal } from "./session";
import { useSheetSwipe } from "./sheet-swipe";
import { PrintSheets } from "./print-sheets";
import { LikeButton } from "./like-button";
import { DeleteButton } from "./set-actions";
import { action, message } from "./client";
import type { Song, Note } from "@/lib/types";
function SheetImage({
  src,
  alt,
  enlarge,
  page,
  ...props
}: React.ImgHTMLAttributes<HTMLImageElement> & {
  enlarge?: () => void;
  page?: number;
}) {
  const [failed, setFailed] = useState(false);
  if (failed)
    return (
      <span className="sheetFailure" role="alert">
        Couldn’t load this page.
        <button
          type="button"
          className="outline"
          onClick={() => setFailed(false)}
        >
          <RotateCw /> Retry
        </button>
      </span>
    );
  const image = (
    <img
      {...props}
      alt={alt}
      src={src}
      ref={(node) => {
        // A server-rendered image can fail before React attaches its error handler.
        if (node?.complete && node.src && !node.naturalWidth) setFailed(true);
      }}
      onError={() => setFailed(true)}
    />
  );
  return enlarge ? (
    <button
      className="sheetButton"
      aria-label={"Enlarge page " + page}
      onClick={enlarge}
    >
      {image}
    </button>
  ) : (
    image
  );
}

export function Sheets({
  song,
  order = [],
  position = 0,
  entry,
}: {
  song: Pick<Song, "title" | "pages" | "page_sizes"> & { description?: string };
  order?: { title: string; href: string }[];
  position?: number;
  entry?: string;
}) {
  const section = useRef<HTMLElement>(null);
  const previousSong = order[position - 1],
    nextSong = order[position + 1];
  const count = song.pages.length;
  const firstPage = entry?.endsWith("-last") ? Math.max(0, count - 1) : 0;
  const [index, setIndex] = useState<number | null>(
    entry === "full-first" || entry === "full-last" ? firstPage : null,
  );
  const [zoom, setZoom] = useState(1);
  const [showReaderControls, setShowReaderControls] = useState(false);
  const controlsLabel = showReaderControls
    ? "Hide reader controls"
    : "Show reader controls";
  const size = index === null ? null : song.page_sizes?.[song.pages[index]];
  const router = useRouter();
  const [changing, navigate] = useTransition();
  function switchSong(href: string, first = true) {
    const mode = index === null ? "inline" : "full";
    const url = href + "?reader=" + mode + (first ? "-first" : "-last");
    navigate(() => {
      if (index === null) router.push(url);
      else router.replace(url);
    });
  }
  function close() {
    setIndex(null);
    setShowReaderControls(false);
    if (entry?.startsWith("full-")) {
      const url = new URL(window.location.href);
      url.searchParams.delete("reader");
      window.history.replaceState(null, "", url);
    }
    if (index !== null) requestAnimationFrame(() => scrollToPage(index));
  }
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
    if (changing) return;
    const to = from + direction;
    if (to >= 0 && to < song.pages.length) {
      if (index === null) scrollToPage(to);
      else {
        setIndex(to);
        setZoom(1);
      }
      return;
    }
    const dest = direction > 0 ? nextSong : previousSong;
    if (dest) switchSong(dest.href, direction > 0);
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
    <section aria-label="Sheet music" id="sheets" ref={section}>
      {song.pages.length === 0 ? (
        <div className="emptySmall">
          <Files size={18} /> No sheet music attached.
        </div>
      ) : (
        song.pages.map((id, i) => (
          <figure key={id} data-page={i}>
            <figcaption>
              <span>
                Page {i + 1} of {song.pages.length}
              </span>
              {i === 0 && <PrintSheets pages={song.pages} />}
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
            <SheetImage
              page={i + 1}
              enlarge={() => {
                setIndex(i);
                setZoom(1);
              }}
              alt={song.title + ", sheet music page " + (i + 1)}
              src={"/api/sheet/" + id}
              width={song.page_sizes?.[id]?.[0]}
              height={song.page_sizes?.[id]?.[1]}
              loading={i ? "lazy" : "eager"}
            />
          </figure>
        ))
      )}
      {index !== null && (
        <Modal
          className={
            count > 0 && !showReaderControls ? "readerFocusMode" : undefined
          }
          title={
            song.title + (count ? ", Page " + (index + 1) + " of " + count : "")
          }
          heading={
            <div className="readerHeading">
              <div aria-live="polite">
                <small>
                  {order.length > 0 &&
                    `Song ${position + 1} of ${order.length} · `}
                  {count ? `Page ${index + 1} of ${count}` : "No sheets"}
                </small>
                <strong>{song.title}</strong>
              </div>
              {order.length > 1 && (
                <>
                  <ChevronDown />
                  <select
                    aria-label="Jump to song"
                    value={position}
                    disabled={changing}
                    onChange={(e) =>
                      switchSong(order[Number(e.target.value)].href)
                    }
                  >
                    {order.map((s, i) => (
                      <option key={s.href} value={i}>
                        {i + 1}. {s.title}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
          }
          headerAction={
            count > 0 && (
              <button
                type="button"
                className="icon readerControlsToggle"
                aria-label={controlsLabel}
                title={controlsLabel}
                aria-expanded={showReaderControls}
                onClick={() => setShowReaderControls((shown) => !shown)}
              >
                <SlidersHorizontal aria-hidden="true" />
                <span>Controls</span>
              </button>
            )
          }
          close={close}
          onKeyDown={(e) => {
            if (
              e.target instanceof HTMLSelectElement ||
              e.altKey ||
              e.ctrlKey ||
              e.metaKey ||
              zoom > 1
            )
              return;
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              turn(index, e.key === "ArrowLeft" ? -1 : 1);
            }
          }}
        >
          {count > 0 && song.description && (
            <details className="readerNotes">
              <summary>Band notes</summary>
              <p>{song.description}</p>
            </details>
          )}
          <div className="viewer" key={index} aria-busy={changing} tabIndex={0}>
            {count ? (
              <SheetImage
                style={{
                  width: zoom * 100 + "%",
                  maxWidth: size
                    ? (size[0] / size[1]) * zoom * 100 + "cqh"
                    : undefined,
                }}
                src={"/api/sheet/" + song.pages[index]}
                alt={song.title + ", page " + (index + 1)}
              />
            ) : (
              <div className="noSheet">
                <h2>{song.title}</h2>
                <p>{song.description || "No sheet music attached."}</p>
              </div>
            )}
          </div>
          <div className="viewerTools">
            <button
              className="icon"
              disabled={changing || (!index && !previousSong)}
              aria-label={
                !index && previousSong ? "Previous song" : "Previous page"
              }
              onClick={() => turn(index, -1)}
            >
              <ChevronLeft />
            </button>
            {!!count && (
              <>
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
              </>
            )}
            {index + 1 < count || nextSong ? (
              <button
                className="readerNext"
                disabled={changing}
                onClick={() => turn(index, 1)}
              >
                <span>
                  {index + 1 < count ? "Next page" : "Next song"}
                  {index + 1 >= count && <strong>{nextSong?.title}</strong>}
                </span>
                <ChevronRight />
              </button>
            ) : (
              <button className="readerNext" onClick={close}>
                <Check />
                Finish
              </button>
            )}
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
    <section className="discussion" id="comments">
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
