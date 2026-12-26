"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import type { LibrarySong } from "@/lib/library";
import { Sheets } from "./song-tools";
import { Listen } from "./listen";
import { useSession } from "./session";
import { useRouter } from "next/navigation";

export function VersionChoices({
  song,
  link,
  chart,
  onLink,
  onChart,
  editor = false,
}: {
  song: LibrarySong;
  link: string;
  chart: string;
  editor?: boolean;
  onLink: (id: string) => void;
  onChart: (id: string) => void;
}) {
  return (
    <div className="versions">
      {!!song.links.length && (
        <label>
          Music version
          <select value={link} onChange={(e) => onLink(e.target.value)}>
            {editor && <option value="">Custom or no link</option>}
            {song.links.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label} · {new URL(l.url).hostname}
              </option>
            ))}
          </select>
        </label>
      )}
      {!!song.charts.length && (
        <label>
          Chart version
          <select value={chart} onChange={(e) => onChart(e.target.value)}>
            {editor && <option value="">Custom or no chart</option>}
            {song.charts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} · {c.pages.length}{" "}
                {c.pages.length === 1 ? "page" : "pages"}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

export function LibraryVersions({
  song,
  selectedLink,
  selectedChart,
}: {
  song: LibrarySong;
  selectedLink?: string;
  selectedChart?: string;
}) {
  const [link, setLink] = useState(
    song.links.find((l) => l.id === selectedLink) ?? song.links[0],
  );
  const [chart, setChart] = useState(
    song.charts.find((c) => c.id === selectedChart) ?? song.charts[0],
  );
  const { run } = useSession(),
    router = useRouter();
  return (
    <>
      <div className="songToolbar">
        <small>
          {song.team_id
            ? `Private to ${song.team_name}`
            : "Shared across all teams"}
        </small>
        <button
          className="textBtn"
          onClick={() =>
            run(() => router.push("/songs/" + song.id + "/versions"))
          }
        >
          <Plus /> Add version
        </button>
      </div>
      <VersionChoices
        song={song}
        link={link?.id ?? ""}
        chart={chart?.id ?? ""}
        onLink={(id) => setLink(song.links.find((l) => l.id === id)!)}
        onChart={(id) => setChart(song.charts.find((c) => c.id === id)!)}
      />
      {link && <Listen key={link.id} url={link.url} title={song.title} />}
      {chart && (
        <Sheets
          key={chart.id}
          song={{
            title: song.title,
            pages: chart.pages,
            page_sizes: song.page_sizes,
          }}
        />
      )}
      {!link && !chart && (
        <p>
          Add a listening link or chart for{" "}
          {song.team_id ? "your team" : "other teams"} to use.
        </p>
      )}
    </>
  );
}
