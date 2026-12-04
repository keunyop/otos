"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ChangeEvent,
} from "react";
import {
  Camera,
  Images,
  ArrowUp,
  ArrowDown,
  X,
  Check,
  RotateCw,
  ChevronLeft,
} from "lucide-react";
import { useSession } from "./session";
import { action, message } from "./client";
import {
  imageTypes,
  imageHelp,
  MAX_BYTES,
  MAX_PAGES,
  type Setlist,
  type Song,
} from "@/lib/types";
type Photo = {
  key: string;
  file?: File;
  src: string;
  id?: string;
  sent?: boolean;
  ready: boolean;
  progress: number;
  failure?: string;
};
function send(
  url: string,
  file: File,
  checksum: string,
  update: (n: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.timeout = 150000;
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.setRequestHeader("x-amz-checksum-sha256", checksum);
    xhr.setRequestHeader("If-None-Match", "*");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) update(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error("Upload failed. Retry this photo."));
    xhr.onerror = xhr.ontimeout = () =>
      reject(new Error("Could not reach photo storage. Retry this photo."));
    xhr.send(file);
  });
}
export function Editor({ list, song }: { list: Setlist; song?: Song }) {
  const router = useRouter(),
    { run } = useSession(),
    [title, setTitle] = useState(song?.title ?? ""),
    [description, setDescription] = useState(song?.description ?? "");
  const [photos, setPhotos] = useState<Photo[]>(
    (song?.pages ?? []).map((id) => ({
      key: id,
      id,
      src: "/api/sheet/" + id,
      ready: true,
      progress: 100,
    })),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [state, setState] = useState("");
  const active = useRef(false),
    songId = useRef(song?.id),
    urls = useRef<string[]>([]);
  useEffect(
    () => () => {
      urls.current.forEach(URL.revokeObjectURL);
    },
    [],
  );
  function update(key: string, change: Partial<Photo>) {
    setPhotos((current) =>
      current.map((p) => (p.key === key ? { ...p, ...change } : p)),
    );
  }
  function select(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    setError("");
    if (photos.length + files.length > MAX_PAGES) {
      setError("Choose up to 16 photos per song.");
      return;
    }
    const add: Photo[] = [];
    for (const file of files) {
      if (
        !imageTypes.includes(file.type) ||
        file.size > MAX_BYTES ||
        !file.size
      ) {
        setError(imageHelp);
        continue;
      }
      const src = URL.createObjectURL(file);
      urls.current.push(src);
      add.push({
        key: crypto.randomUUID(),
        src,
        file,
        ready: false,
        progress: 0,
      });
    }
    setPhotos((current) => [...current, ...add]);
  }
  function move(index: number, direction: number) {
    setPhotos((current) => {
      const next = current.slice();
      [next[index], next[index + direction]] = [
        next[index + direction],
        next[index],
      ];
      return next;
    });
  }
  async function upload(p: Photo) {
    if (p.ready) return p.id!;
    let id = p.id;
    try {
      update(p.key, { failure: "", progress: 0 });
      if (!p.sent) {
        const file = p.file!,
          digest = await crypto.subtle.digest(
            "SHA-256",
            await file.arrayBuffer(),
          );
        const checksum = btoa(String.fromCharCode(...new Uint8Array(digest)));
        const grant = await action("prepare-photo", {
          set: list.id,
          mime: file.type,
          size: file.size,
          checksum,
        });
        await send(grant.url, file, checksum, (n) =>
          update(p.key, { progress: n }),
        );
        id = grant.id;
        update(p.key, { id, sent: true });
      }
      await action("verify-photo", { set: list.id, id });
      update(p.key, { ready: true, progress: 100 });
      return id!;
    } catch (e) {
      update(p.key, { failure: message(e) });
      throw e;
    }
  }
  async function save() {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError("");
    try {
      const ids: string[] = [];
      let failed = false;
      for (let i = 0; i < photos.length; i++) {
        setState("Uploading page " + (i + 1) + " of " + photos.length);
        try {
          ids.push(await upload(photos[i]));
        } catch {
          failed = true;
        }
      }
      if (failed)
        throw new Error(
          "Your song is still here. Retry the marked photos, then save.",
        );
      songId.current ??= crypto.randomUUID();
      setState("Saving song…");
      await action(song ? "edit-song" : "add-song", {
        set: list.id,
        song: songId.current,
        title,
        description,
        pages: ids,
      });
      router.push("/setlists/" + list.id);
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      active.current = false;
      setState("");
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    run(save);
  }
  async function retry(p: Photo) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError("");
    try {
      await upload(p);
    } catch (e) {
      setError(message(e));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return (
    <main className="narrow">
      <Link className="back" href={"/setlists/" + list.id}>
        <ChevronLeft />
        {list.title}
      </Link>
      <h1>{song ? "Edit song" : "Add song"}</h1>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>
            Song title
            <input
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoComplete="off"
            />
          </label>
          <label>
            Description <em>Optional</em>
            <textarea
              rows={2}
              maxLength={4000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <div className="label">
            Sheet music <em>Optional</em>
          </div>
          <div className="pickers">
            <label className="outline filePick">
              <Images />
              Choose photos
              <input
                type="file"
                aria-label="Choose photos"
                accept="image/*"
                multiple
                onChange={select}
              />
            </label>
            <label className="outline filePick">
              <Camera />
              Camera
              <input
                type="file"
                aria-label="Take a photo"
                accept="image/*"
                capture="environment"
                onChange={select}
              />
            </label>
          </div>
          <small>JPEG, PNG or WebP · Up to 20 MB each</small>
        </fieldset>
        <ol className="photoList">
          {photos.map((p, i) => (
            <li key={p.key}>
              <img src={p.src} alt={"Preview of page " + (i + 1)} />
              <div className="photoInfo">
                <strong>Page {i + 1}</strong>
                <small>
                  {p.ready
                    ? "Ready"
                    : p.failure
                      ? "Upload failed"
                      : busy
                        ? p.progress + "% uploaded"
                        : "Selected"}
                </small>
                {busy && !p.ready && <progress max={100} value={p.progress} />}
              </div>
              <div className="moves">
                <button
                  type="button"
                  className="icon"
                  aria-label={"Move page " + (i + 1) + " up"}
                  disabled={busy || i === 0}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  className="icon"
                  aria-label={"Move page " + (i + 1) + " down"}
                  disabled={busy || i === photos.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown />
                </button>
                <button
                  type="button"
                  className="icon"
                  disabled={busy}
                  aria-label={"Remove page " + (i + 1)}
                  onClick={() =>
                    setPhotos(photos.filter((q) => q.key !== p.key))
                  }
                >
                  <X />
                </button>
              </div>
              {p.failure && (
                <div className="failure">
                  <small>{p.failure}</small>
                  <button
                    type="button"
                    className="outline"
                    disabled={busy}
                    onClick={() => run(() => retry(p))}
                  >
                    <RotateCw />
                    Retry photo
                  </button>
                </div>
              )}
            </li>
          ))}
        </ol>
        {error && <p role="alert">{error}</p>}
        <div className="saveBar">
          <button className="primary wide" disabled={busy}>
            <Check />
            {busy ? state || "Working…" : "Save song"}
          </button>
          <span className="sr" role="status">
            {state}
          </span>
        </div>
      </form>
    </main>
  );
}
