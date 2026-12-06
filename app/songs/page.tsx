import Link from "next/link";
import { searchSongs } from "@/lib/library";
export default async function Library({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const params = await searchParams,
    q = String(params.q ?? "").slice(0, 160),
    page = Math.max(1, Math.min(100000, parseInt(params.page ?? "1") || 1));
  const songs = await searchSongs(q, (page - 1) * 30, 31);
  const href = (p: number) =>
    "/songs?q=" + encodeURIComponent(q) + "&page=" + p;
  return (
    <main>
      <Link href="/" className="back">
        ← Setlists
      </Link>
      <h1>Song library</h1>
      <form action="/songs" role="search" className="setSearch">
        <label htmlFor="library-query">Search by song title</label>
        <div>
          <input
            id="library-query"
            type="search"
            name="q"
            defaultValue={q}
            maxLength={160}
          />
          <button className="primary">Search</button>
        </div>
      </form>
      <ul className="index">
        {songs.slice(0, 30).map((s) => (
          <li key={s.id}>
            <Link href={"/songs/" + s.id}>
              <div>
                <strong>{s.title}</strong>
                <small>
                  {s.pages.length} {s.pages.length === 1 ? "page" : "pages"} ·{" "}
                  {s.likes} {s.likes === 1 ? "like" : "likes"}
                </small>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {!songs.length && (
        <p>
          {q
            ? "No matching songs."
            : "Songs will appear here when added to a setlist."}
        </p>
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
