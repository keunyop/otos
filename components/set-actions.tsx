"use client";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Share2,
  Copy,
  Check,
  Pencil,
  ArrowUp,
  ArrowDown,
  Trash2,
} from "lucide-react";
import { Modal, useSession } from "./session";
import { action, message } from "./client";
import { type Setlist, vancouverToday } from "@/lib/types";
export function SetForm({ list }: { list?: Setlist }) {
  const { run } = useSession(),
    [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    router = useRouter();
  const id = useRef("");
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const values = Object.fromEntries(new FormData(e.currentTarget));
      await action(list ? "edit-setlist" : "create-setlist", {
        ...values,
        set: id.current,
      });
      setOpen(false);
      if (!list) router.push("/setlists/" + id.current + "/add");
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className={list ? "outline" : "primary"}
        onClick={() =>
          run(() => {
            id.current = list?.id ?? crypto.randomUUID();
            setError("");
            setOpen(true);
          })
        }
      >
        {list ? <Pencil /> : <Plus />}
        {list ? "Edit setlist" : "New setlist"}
      </button>
      {open && (
        <Modal
          close={() => {
            if (!busy) setOpen(false);
          }}
          title={list ? "Edit setlist" : "New setlist"}
        >
          <form onSubmit={save}>
            <label>
              Setlist title
              <input
                name="title"
                required
                maxLength={160}
                defaultValue={list?.title}
                placeholder="Sunday worship"
              />
            </label>
            <label>
              Service date
              <input
                type="date"
                name="date"
                required
                defaultValue={list?.date ?? vancouverToday()}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="primary wide" disabled={busy}>
              {busy
                ? "Saving…"
                : list
                  ? "Save changes"
                  : "Create and add first song"}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
export function AddSong({ set }: { set: string }) {
  const { run } = useSession(),
    router = useRouter();
  return (
    <button
      className="primary"
      onClick={() => run(() => router.push("/setlists/" + set + "/add"))}
    >
      <Plus />
      Add song
    </button>
  );
}
export function Share({ set, title }: { set: string; title: string }) {
  const [copy, setCopy] = useState(false),
    [done, setDone] = useState(false),
    [manual, setManual] = useState("");
  async function share() {
    const url = new URL("/setlists/" + set, location.origin).href;
    if (navigator.share && !copy) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setCopy(true);
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setDone(true);
      setTimeout(() => setDone(false), 2400);
    } catch {
      setManual(url);
    }
  }
  return (
    <>
      <button className="outline" onClick={share}>
        {done ? <Check /> : copy ? <Copy /> : <Share2 />}
        {done ? "Link copied" : copy ? "Copy link" : "Share setlist"}
      </button>
      {!done && !copy && (
        <button
          className="copy"
          aria-label="Copy link"
          title="Copy link"
          onClick={async () => {
            const url = location.origin + "/setlists/" + set;
            try {
              await navigator.clipboard.writeText(url);
              setDone(true);
              setTimeout(() => setDone(false), 2400);
            } catch {
              setManual(url);
            }
          }}
        >
          <Copy size={17} />
        </button>
      )}
      {manual && (
        <Modal title="Copy link" close={() => setManual("")}>
          <input
            readOnly
            value={manual}
            aria-label="Setlist link"
            onFocus={(e) => e.target.select()}
          />
        </Modal>
      )}
    </>
  );
}
export function Move({
  set,
  song,
  index,
  count,
}: {
  set: string;
  song: string;
  index: number;
  count: number;
}) {
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    router = useRouter();
  async function move(direction: number) {
    setBusy(true);
    try {
      await action("move-song", { set, song, direction });
      router.refresh();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="moves">
      <button
        className="icon"
        disabled={busy || index === 0}
        aria-label="Move song up"
        onClick={() => move(-1)}
      >
        <ArrowUp />
      </button>
      <button
        className="icon"
        disabled={busy || index === count - 1}
        aria-label="Move song down"
        onClick={() => move(1)}
      >
        <ArrowDown />
      </button>
      {err && <small role="alert">{err}</small>}
    </div>
  );
}
export function DeleteButton({
  what,
  data,
  destination,
}: {
  what: "song" | "setlist" | "comment";
  data: object;
  destination?: string;
}) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    router = useRouter();
  async function remove() {
    setBusy(true);
    try {
      await action("delete-" + what, data);
      setOpen(false);
      if (destination) router.push(destination);
      router.refresh();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="textBtn danger"
        aria-label={"Delete " + what}
        onClick={() => setOpen(true)}
      >
        <Trash2 size={16} />
        {what === "comment" ? "Delete" : "Delete " + what}
      </button>
      {open && (
        <Modal
          title={"Delete this " + what + "?"}
          close={() => {
            if (!busy) setOpen(false);
          }}
        >
          <p>
            {what === "setlist"
              ? "Its songs, sheet music and comments will also be removed."
              : what === "song"
                ? "Its sheet music and comments will also be removed."
                : "Your selection will be permanently removed."}
          </p>
          {err && <p role="alert">{err}</p>}
          <div className="actions">
            <button className="outline" onClick={() => setOpen(false)}>
              Keep {what}
            </button>
            <button className="destructive" disabled={busy} onClick={remove}>
              Delete {what}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
