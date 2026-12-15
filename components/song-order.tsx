"use client";
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowDownUp,
  Check,
  ChevronRight,
  Music2,
  Pencil,
} from "lucide-react";
import { AddSong } from "./set-actions";
import { SongMeta } from "./song-meta";
import { action, message } from "./client";
import { useRouter } from "next/navigation";

type Item = {
  id: string;
  title: string;
  cue: string;
  pages: number;
  audio: boolean;
  likes: number;
  editable: boolean;
};

export function SongOrder({
  set,
  manager,
  songs,
}: {
  set: string;
  manager: boolean;
  songs: Item[];
}) {
  const router = useRouter();
  const [reorder, setReorder] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [items, setItems] = useOptimistic(songs);
  const sorting = manager && reorder && songs.length > 1;
  function move(index: number, direction: 1 | -1) {
    const to = index + direction;
    if (pending || !items[to]) return;
    const next = items.slice();
    const [song] = next.splice(index, 1);
    next.splice(to, 0, song);
    setError("");
    startTransition(async () => {
      setItems(next);
      try {
        await action("move-song", { set, song: song.id, direction });
        startTransition(() => router.refresh());
      } catch (e) {
        setError(message(e));
      }
    });
  }

  return (
    <section aria-label="Song order">
      <div className="songOrderTitle">
        <h2 className="sectionTitle">
          Song order <span className="count">{songs.length}</span>
        </h2>
        <div className="actions">
          {manager && songs.length > 1 && (
            <button
              className={sorting ? "primary" : "textBtn"}
              aria-pressed={sorting}
              disabled={pending}
              onClick={() => {
                setReorder(!sorting);
                setError("");
              }}
            >
              {sorting ? (
                <>
                  <Check />
                  Done
                </>
              ) : (
                <>
                  <ArrowDownUp />
                  Reorder
                </>
              )}
            </button>
          )}
          {!sorting && <AddSong set={set} />}
        </div>
      </div>
      {sorting && (
        <p className="orderHint" role="status">
          {pending
            ? "Saving order…"
            : "Use the arrows to move songs. Changes save automatically."}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {!songs.length ? (
        <div className="archiveEmpty">
          <Music2 />
          <p>Add your first song or reuse one from the song library.</p>
        </div>
      ) : (
        <ol className="songs">
          {items.map((s, i) => {
            const href = `/setlists/${set}/songs/${s.id}`;
            const number = (
              <span className="track">{String(i + 1).padStart(2, "0")}</span>
            );
            return (
              <li key={s.id} className="songRow">
                {sorting ? (
                  <>
                    {number}
                    <h3>{s.title}</h3>
                    <div className="moves">
                      {([-1, 1] as const).map((direction) => (
                        <button
                          key={direction}
                          className="icon"
                          aria-disabled={pending || !items[i + direction]}
                          aria-label={`Move ${s.title} ${direction === -1 ? "up" : "down"}`}
                          onClick={() => move(i, direction)}
                        >
                          {direction === -1 ? <ArrowUp /> : <ArrowDown />}
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <Link className="songLink" href={href}>
                      {number}
                      <div>
                        <h3>{s.title}</h3>
                        {s.cue && <p>{s.cue}</p>}
                        <SongMeta {...s} />
                      </div>
                      {!s.editable && <ChevronRight />}
                    </Link>
                    {s.editable && (
                      <Link
                        className="icon"
                        href={href + "/edit"}
                        aria-label={"Edit " + s.title}
                      >
                        <Pencil />
                      </Link>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
