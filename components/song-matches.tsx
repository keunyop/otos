"use client";
import { useEffect, useState } from "react";
import type { LibrarySong } from "@/lib/library";
export function SongMatches({
  set,
  query,
  choose,
}: {
  set: string;
  query: string;
  choose: (s: LibrarySong) => void;
}) {
  const [matches, setMatches] = useState<LibrarySong[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  useEffect(() => {
    const ctl = new AbortController();
    setMatches([]);
    setError("");
    setLoading(!!query.trim());
    const timer = setTimeout(async () => {
      if (!query.trim()) return;
      try {
        const r = await fetch(
          "/api/library?" + new URLSearchParams({ set, q: query }),
          {
            signal: ctl.signal,
          },
        );
        if (!r.ok) throw Error();
        const items = await r.json();
        if (!ctl.signal.aborted) setMatches(items);
      } catch {
        if (!ctl.signal.aborted) setError("Could not search the song library.");
      } finally {
        if (!ctl.signal.aborted) setLoading(false);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [query, set]);
  if (!query.trim()) return null;
  return (
    <>
      {error && <small role="alert">{error}</small>}
      {!error && (
        <small className="matchStatus" role="status">
          {loading
            ? "Searching…"
            : matches.length
              ? "Matching songs"
              : "No match. Save to create a new song."}
        </small>
      )}
      {matches.length > 0 && (
        <ul className="songMatches" aria-label="Matching songs">
          {matches.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => choose(s)}>
                <strong>{s.title}</strong>
                <small>
                  {s.team_id ? "Private" : "Public"} · {s.links.length}{" "}
                  {s.links.length === 1 ? "link" : "links"} · {s.charts.length}{" "}
                  {s.charts.length === 1 ? "chart" : "charts"}
                </small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
