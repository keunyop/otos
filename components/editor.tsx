"use client";
import { VersionChoices } from "./versions";
import { SongMatches } from "./song-matches";
import { DeleteButton } from "./set-actions";
import type { LibrarySong } from "@/lib/library";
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
  sourcePage?: string;
  src: string;
  id?: string;
  stage?: "Uploading…" | "Checking photo…";
  ready: boolean;
  failure?: string;
};
async function send(url: string, fields: Record<string, string>, file: File) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append("file", file);
  // S3 checks the signed POST policy. The same-origin verification endpoint
  // checks the stored bytes before the client marks this page as ready.
  await fetch(url, {
    method: "POST",
    mode: "no-cors",
    credentials: "omit",
    body: form,
    signal: AbortSignal.timeout(150000),
  });
}
type EditorProps =
  | {
      list: Setlist;
      song?: Song;
      catalog?: LibrarySong | null;
      library?: never;
    }
  | { library: LibrarySong; list?: never; song?: never; catalog?: never };
export function Editor({ list, song, catalog, library }: EditorProps) {
  const router = useRouter(),
    { run } = useSession();
  const [photos, setPhotos] = useState<Photo[]>(
    (song?.pages ?? []).map((id) => ({
      key: id,
      id,
      src: "/api/sheet/" + id,
      ready: true,
    })),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [state, setState] = useState("");
  const formRef = useRef<HTMLFormElement>(null),
    [query, setQuery] = useState(""),
    [source, setSource] = useState<LibrarySong | null>(catalog ?? null),
    [visibility, setVisibility] = useState<"public" | "private">("public"),
    [linkId, setLinkId] = useState(song?.link_id ?? ""),
    [chartId, setChartId] = useState(song?.chart_id ?? ""),
    [saved, setSaved] = useState("");
  // A version can be published in a second tab while this date is being edited.
  const sourceId = source?.id;
  useEffect(() => {
    if (!sourceId) return;
    const controller = new AbortController();
    async function refreshChoices() {
      try {
        const response = await fetch("/api/library?id=" + sourceId, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) return;
        const item: LibrarySong = await response.json();
        if (!controller.signal.aborted)
          setSource((current) => (current?.id === item.id ? item : current));
      } catch {
        // Keep the existing selection when offline.
      }
    }
    window.addEventListener("focus", refreshChoices);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refreshChoices);
    };
  }, [sourceId]);
  function chooseLink(item: LibrarySong, id: string) {
    setLinkId(id);
    const input = formRef.current!.elements.namedItem(
      "listeningUrl",
    ) as HTMLInputElement;
    input.value = item.links.find((link) => link.id === id)?.url ?? "";
  }
  function chooseChart(item: LibrarySong, id: string) {
    const pages = item.charts.find((c) => c.id === id)?.pages ?? [];
    const personal = photos.filter((p) => p.file);
    if (personal.length + pages.length > MAX_PAGES) {
      setError("Remove some photos first. A song can have up to 16 pages.");
      return false;
    }
    if (
      song &&
      photos.length &&
      !window.confirm(
        "Replace the saved pages for this date? You can still go back without saving.",
      )
    )
      return false;
    setError("");
    setChartId(personal.length ? "" : id);
    setPhotos([
      ...pages.map((page) => ({
        key: page,
        sourcePage: page,
        src: "/api/sheet/" + page,
        ready: false,
      })),
      ...personal,
    ]);
    return true;
  }
  function choose(item: LibrarySong) {
    if (!chooseChart(item, item.charts[0]?.id ?? "")) return;
    const title = formRef.current!.elements.namedItem(
      "title",
    ) as HTMLInputElement;
    title.value = item.title;
    chooseLink(item, item.links[0]?.id ?? "");
    // Removing a private match keeps its title in the form. Keep it private too.
    if (item.team_id) setVisibility("private");
    setQuery("");
    setSource(item);
  }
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
      });
    }
    if (add.length) setChartId("");
    setPhotos((current) => [...current, ...add]);
  }
  function move(index: number, direction: number) {
    setChartId("");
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
    try {
      update(p.key, { failure: "", stage: "Uploading…" });
      if (p.sourcePage && list) {
        const copy = await action("copy-photo", {
          set: list.id,
          id: p.sourcePage,
        });
        update(p.key, { ready: true, id: copy.id, stage: undefined });
        return copy.id as string;
      }
      const file = p.file!,
        digest = await crypto.subtle.digest(
          "SHA-256",
          await file.arrayBuffer(),
        );
      const checksum = btoa(String.fromCharCode(...new Uint8Array(digest)));
      const grant = await action(
        library ? "prepare-version-photo" : "prepare-photo",
        {
          set: list?.id,
          library: library?.id,
          mime: file.type,
          size: file.size,
          checksum,
        },
      );
      await send(grant.url, grant.fields, file);
      update(p.key, { stage: "Checking photo…" });
      await action("verify-photo", { id: grant.id });
      update(p.key, { ready: true, id: grant.id, stage: undefined });
      return grant.id as string;
    } catch (e) {
      update(p.key, { failure: message(e), stage: undefined });
      throw e;
    }
  }
  async function save(
    title: string,
    description: string,
    listeningUrl: string,
    another: boolean,
  ) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError("");
    setSaved("");
    try {
      if (library && !listeningUrl.trim() && !photos.length)
        throw new Error("Add a listening link, a chart or both.");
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
      if (library) {
        const version = await action("add-version", {
          library: library.id,
          label: title,
          listeningUrl,
          pages: ids,
        });
        const query = new URLSearchParams();
        if (version.link) query.set("link", version.link);
        if (version.chart) query.set("chart", version.chart);
        router.replace("/songs/" + library.id + "?" + query);
        router.refresh();
        return;
      }
      songId.current ??= crypto.randomUUID();
      setState("Saving song…");
      await action(song ? "edit-song" : "add-song", {
        set: list.id,
        song: songId.current,
        title,
        description,
        listeningUrl,
        source: source?.id,
        visibility: song || source ? undefined : visibility,
        pages: ids,
      });
      if (another) {
        formRef.current?.reset();
        songId.current = undefined;
        setPhotos([]);
        urls.current.forEach(URL.revokeObjectURL);
        urls.current = [];
        setSource(null);
        setQuery("");
        setSaved(title.trim());
        requestAnimationFrame(() => {
          window.scrollTo(0, 0);
          formRef.current
            ?.querySelector("input")
            ?.focus({ preventScroll: true });
        });
      } else {
        router.replace("/setlists/" + list.id);
      }
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      active.current = false;
      setState("");
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const another =
      (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
      "another";
    run(() =>
      save(
        String(values.get("title") ?? ""),
        String(values.get("description") ?? ""),
        String(values.get("listeningUrl") ?? ""),
        another,
      ),
    );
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
      <Link
        className="back"
        href={library ? "/songs/" + library.id : "/setlists/" + list.id}
      >
        <ChevronLeft />
        <span>{library?.title ?? list?.title}</span>
      </Link>
      <h1>{library ? "Add version" : song ? "Edit song" : "Add song"}</h1>
      {saved && list && (
        <p className="savedSong" role="status">
          <Check size={18} /> Added “{saved}”
          <Link href={"/setlists/" + list.id}>View setlist</Link>
        </p>
      )}
      <form ref={formRef} onSubmit={submit} className="songForm">
        <fieldset disabled={busy}>
          {library ? (
            <>
              <p>
                Add a listening link, a chart or both to{" "}
                <strong>{library.title}</strong>.{" "}
                {library.team_id
                  ? `Only members of ${library.team_name} can use this version.`
                  : "Anyone browsing the library can use this version."}{" "}
                Existing setlists stay the same.
              </p>
              <label>
                Version name
                <input
                  name="title"
                  required
                  maxLength={80}
                  placeholder="Acoustic · Key of G"
                />
              </label>
              <small>
                Use the artist, key or arrangement to help bands choose.
              </small>
            </>
          ) : (
            <>
              <label>
                Song title
                <input
                  required
                  maxLength={160}
                  name="title"
                  aria-describedby="song-help"
                  placeholder={
                    song ? undefined : "Search or enter a song title"
                  }
                  onInput={(e) => {
                    setQuery(e.currentTarget.value);
                    setSaved("");
                  }}
                  defaultValue={song?.title ?? ""}
                  autoComplete="off"
                />
              </label>
              <small id="song-help">
                {song || source
                  ? "Your edits apply only to this setlist."
                  : "Choose a match or enter a new title. Band notes stay in this setlist."}
              </small>
              {source && (
                <>
                  <div className="selectedSong">
                    <strong>
                      {source.team_id ? "Private library" : "Public library"} ·{" "}
                      {source.title}
                    </strong>
                    {!song && (
                      <button
                        type="button"
                        className="textBtn"
                        onClick={() => {
                          chooseLink(source, "");
                          setChartId("");
                          setSource(null);
                          setPhotos((current) =>
                            current.filter((p) => !p.sourcePage),
                          );
                          setQuery(
                            formRef.current?.querySelector("input")?.value ??
                              "",
                          );
                        }}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <VersionChoices
                    editor
                    song={source}
                    link={linkId}
                    chart={chartId}
                    onLink={(id) => chooseLink(source, id)}
                    onChart={(id) => chooseChart(source, id)}
                  />
                  <Link
                    className="textBtn"
                    href={"/songs/" + source.id + "/versions"}
                    target="_blank"
                    rel="noopener"
                  >
                    {source.team_id
                      ? "Add a team version"
                      : "Add a shared version"}{" "}
                    ↗
                  </Link>
                </>
              )}
              {!song && !source && (
                <>
                  <SongMatches set={list.id} query={query} choose={choose} />
                  <fieldset
                    className="songVisibility"
                    aria-describedby="visibility-help"
                  >
                    <legend>Save new song to</legend>
                    <div>
                      {(["public", "private"] as const).map((value) => (
                        <label key={value}>
                          <input
                            type="radio"
                            name="visibility"
                            value={value}
                            checked={visibility === value}
                            onChange={() => setVisibility(value)}
                          />
                          {value === "private"
                            ? "Private library"
                            : "Public library"}
                        </label>
                      ))}
                    </div>
                    <small id="visibility-help" aria-live="polite">
                      {visibility === "private"
                        ? `Only members of ${list.team_name} can see the title, link and charts.`
                        : "Anyone can see the title, link and charts."}
                    </small>
                  </fieldset>
                </>
              )}
              <label>
                Band notes <em>Optional</em>
                <textarea
                  rows={2}
                  maxLength={4000}
                  name="description"
                  placeholder="Key, tempo, intro or transition cues…"
                  defaultValue={song?.description ?? ""}
                />
              </label>
            </>
          )}
          <label id="listening-link">
            Listening link <em>Optional</em>
            <input
              type="url"
              name="listeningUrl"
              placeholder="https://…"
              maxLength={2048}
              onChange={() => setLinkId("")}
              defaultValue={song?.listening_url ?? ""}
            />
          </label>
          <div className="label" id="sheet-music">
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
          <small>
            JPEG, PNG or WebP · 20 MB each · Up to {MAX_PAGES} pages
          </small>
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
                      : (p.stage ?? "Selected")}
                </small>
                {p.stage && <progress aria-label={p.stage} />}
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
                  onClick={() => {
                    setChartId("");
                    setPhotos(photos.filter((q) => q.key !== p.key));
                  }}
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
            {busy
              ? state || "Working…"
              : library
                ? library.team_id
                  ? "Save team version"
                  : "Publish version"
                : "Save song"}
          </button>
          {!song && !library && (
            <button className="outline wide" value="another" disabled={busy}>
              Save &amp; add another
            </button>
          )}
          <span className="sr" role="status">
            {state}
          </span>
        </div>
      </form>
      {song && (
        <DeleteButton
          what="song"
          data={{ set: list.id, song: song.id }}
          destination={"/setlists/" + list.id}
        />
      )}
    </main>
  );
}
