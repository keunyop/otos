import Link from "next/link";
import { ChevronRight, Music2 } from "lucide-react";
import { SearchForm } from "@/components/search";
import { SongMeta } from "@/components/song-meta";
import { searchSongs } from "@/lib/library";
export default async function Library({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const params = await searchParams,
    q = String(params.q ?? "")
      .trim()
      .slice(0, 160),
    page = Math.max(1, Math.min(100000, parseInt(params.page ?? "1") || 1));
  const songs = await searchSongs(q, (page - 1) * 30, 31);
  const href = (p: number) =>
    "/songs?q=" + encodeURIComponent(q) + "&page=" + p;
  return (
    <main className="library">
      <div className="pageTitle">
        <h1>Song library</h1>
        <SearchForm query={q} library />
      </div>
      <ul className="index">
        {songs.slice(0, 30).map((s) => (
          <li key={s.id}>
            <Link href={"/songs/" + s.id}>
              <div>
                <strong>{s.title}</strong>
                <SongMeta
                  pages={0}
                  audio={!!s.links.length}
                  versions={{ links: s.links.length, charts: s.charts.length }}
                  likes={s.likes}
                />
              </div>
              <span>
                <ChevronRight />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {!songs.length && (
        <div className="archiveEmpty">
          <Music2 />
          <p>
            {q
              ? "No matching songs."
              : "Songs will appear here when added to a setlist."}
          </p>
        </div>
      )}
      <div className="actions">
        {page > 1 && (
          <Link className="outline" href={href(page - 1)}>
            Previous page
          </Link>
        )}
        {songs.length > 30 && (
          <Link className="outline" href={href(page + 1)}>
            Next page
          </Link>
        )}
      </div>
    </main>
  );
}
