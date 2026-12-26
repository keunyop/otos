import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { ChevronRight, LockKeyhole, Music2 } from "lucide-react";
import { SearchForm } from "@/components/search";
import { SongMeta } from "@/components/song-meta";
import { TeamBar } from "@/components/teams";
import { member } from "@/lib/auth";
import { searchSongs } from "@/lib/library";
import { teamsFor } from "@/lib/teams";
export default async function Library({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; team?: string }>;
}) {
  const params = await searchParams,
    q = String(params.q ?? "")
      .trim()
      .slice(0, 160),
    page = Math.max(1, Math.min(100000, parseInt(params.page ?? "1") || 1));
  const user = await member();
  const teams = user ? await teamsFor(user.id) : [];
  const team = teams.find((t) => t.id === params.team);
  if (params.team && !team) notFound();
  const selected = (await cookies()).get("okos-team")?.value;
  const active = team ?? teams.find((t) => t.id === selected) ?? teams[0];
  const songs = await searchSongs(
    q,
    (page - 1) * 30,
    31,
    team && user
      ? { user: user.id, team: team.id, includePublic: false }
      : undefined,
  );
  const href = (p: number) =>
    "/songs?" +
    new URLSearchParams({ ...(team && { team: team.id }), q, page: String(p) });
  return (
    <main className="library">
      <h1>Song library</h1>
      <div className="browse">
        {active && (
          <nav aria-label="Song libraries">
            <Link href="/songs" aria-current={!team ? "page" : undefined}>
              Public library
            </Link>
            <Link
              href={"/songs?team=" + active.id}
              aria-current={team ? "page" : undefined}
            >
              <LockKeyhole size={16} /> Private library
            </Link>
          </nav>
        )}
        <SearchForm query={q} library team={team?.id} />
      </div>
      {team && <TeamBar teams={teams} active={team} library />}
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
              : team
                ? "Choose Private library when adding a new song to this team’s setlist."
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
