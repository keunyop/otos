"use client";
import { useEffect, useState } from "react";
import type { LibrarySong } from "@/lib/library";
export function SongMatches({
  query,
  choose,
}: {
  query: string;
  choose: (s: LibrarySong) => void;
}) {
  const [matches, setMatches] = useState<LibrarySong[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    const ctl = new AbortController();
    setMatches([]);
    setError("");
    const timer = setTimeout(async () => {
      if (!query.trim()) return;
      try {
        const r = await fetch("/api/library?q=" + encodeURIComponent(query), {
          signal: ctl.signal,
        });
        if (!r.ok) throw Error();
        const items = await r.json();
        if (!ctl.signal.aborted) setMatches(items);
      } catch {
        if (!ctl.signal.aborted) setError("Could not search the song library.");
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [query]);
  return (
    <>
      {error && <small role="alert">{error}</small>}
      {matches.length > 0 && (
        <ul className="songMatches" aria-label="Matching songs">
          {matches.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => choose(s)}>
                <strong>{s.title}</strong>
                <small>
                  {s.pages.length} {s.pages.length === 1 ? "page" : "pages"}
                  {s.listening_url ? " · Listening link" : ""}
                </small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
