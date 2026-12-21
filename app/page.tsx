import Link from "next/link";
import { cookies } from "next/headers";
import { teamsFor } from "@/lib/teams";
import { JoinTeam, TeamBar } from "@/components/teams";
import { PrivateSet } from "@/components/session";
import {
  ArrowRight,
  AudioLines,
  CalendarDays,
  ChevronRight,
  ListMusic,
  Music2,
} from "lucide-react";
import { getHome, getNextSet } from "@/lib/read";
import { member } from "@/lib/auth";
import { longDate, vancouverToday, type Setlist } from "@/lib/types";
import { SetForm } from "@/components/set-actions";
import { SearchForm } from "@/components/search";

function SetCount({ count }: { count: number }) {
  return (
    <>
      {count} {count === 1 ? "song" : "songs"}
    </>
  );
}

function Index({ items }: { items: Setlist[] }) {
  return (
    <ul className="index">
      {items.map((s) => {
        const date = new Date(s.date + "T12:00:00Z");
        const month = date.toLocaleString("en-CA", {
          month: "short",
          timeZone: "UTC",
        });
        const weekday = date.toLocaleString("en-CA", {
          weekday: "long",
          timeZone: "UTC",
        });
        return (
          <li key={s.id}>
            <Link href={"/setlists/" + s.id}>
              <time dateTime={s.date} aria-label={longDate(s.date)}>
                {month}
                <b>{date.getUTCDate()}</b>
              </time>
              <div>
                <strong>{s.title}</strong>
                <small>
                  {weekday} · {date.getUTCFullYear()}
                </small>
              </div>
              <span>
                <SetCount count={s.count} />
                <ChevronRight />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Vinyl() {
  return (
    <div className="vinyl" aria-hidden="true">
      <div>
        <AudioLines />
        <i />
        okos
      </div>
    </div>
  );
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; view?: string; team?: string }>;
}) {
  const params = await searchParams;
  const q = String(params.q ?? "")
    .trim()
    .slice(0, 160);
  const today = vancouverToday();
  const user = await member();
  if (!user) return <PrivateSet home />;
  const teams = await teamsFor(user.id);
  const selected = params.team || (await cookies()).get("okos-team")?.value;
  const team = teams.find((t) => t.id === selected) ?? teams[0];
  if (!team)
    return (
      <main className="narrow home">
        <h1>Setlists</h1>
        <JoinTeam />
        <Link className="back" href="/teams">
          Manage teams <ArrowRight />
        </Link>
      </main>
    );
  const [next, all] = await Promise.all([
    getNextSet(today, user.id, team.id),
    getHome(q, user.id, team.id),
  ]);
  const views = [
    { id: "all", title: "All setlists" },
    { id: "upcoming", title: "Upcoming" },
    { id: "past", title: "Past" },
    ...(user ? [{ id: "mine", title: "Mine" }] : []),
  ];
  const view = views.find((v) => v.id === params.view) ?? views[0];
  const items =
    view.id === "mine"
      ? all.filter((s) => s.owner === user?.id)
      : view.id === "past"
        ? all.filter((s) => s.date < today)
        : view.id === "upcoming"
          ? all.filter((s) => s.date >= today).reverse()
          : all;
  return (
    <main className="home">
      <TeamBar active={team} teams={teams} />
      <div className="pageTitle">
        <h1>Setlists</h1>
        <SetForm team={team} />
      </div>
      <section className="featured" aria-label="Next up">
        <div className="featuredText">
          <div className="kicker">
            <CalendarDays size={16} />
            {next?.date === today ? "Today" : "Next up"}
          </div>
          {next ? (
            <>
              <h2>
                <Link href={"/setlists/" + next.id}>{next.title}</Link>
              </h2>
              <p>
                <time dateTime={next.date}>{longDate(next.date)}</time>
                <span>
                  <ListMusic size={17} />
                  <SetCount count={next.count} />
                </span>
              </p>
              <Link className="darkButton" href={"/setlists/" + next.id}>
                Open setlist <ArrowRight />
              </Link>
            </>
          ) : (
            <>
              <h2>No upcoming setlists</h2>
              <p>Choose New setlist to plan your next service.</p>
            </>
          )}
        </div>
        <Vinyl />
      </section>
      <section id="all-setlists" aria-label="Browse setlists">
        <h2 className="sr">{view.title}</h2>
        <div className="browse">
          <nav aria-label="Filter setlists">
            {views.map((v) => (
              <Link
                key={v.id}
                scroll={false}
                aria-current={v === view ? "page" : undefined}
                href={{
                  pathname: "/",
                  query: {
                    team: team.id,
                    ...(q ? { q } : {}),
                    ...(v.id !== "all" ? { view: v.id } : {}),
                  },
                }}
              >
                {v.title}
              </Link>
            ))}
          </nav>
          <SearchForm query={q} view={view.id} team={team.id} />
        </div>
        {items.length ? (
          <Index items={items} />
        ) : (
          <div className="archiveEmpty">
            <Music2 />
            <p>
              {q
                ? "No setlists match your search."
                : view.id === "mine"
                  ? "Setlists you create will appear here."
                  : view.id === "all"
                    ? "No setlists yet."
                    : "No " + view.id + " setlists."}
            </p>
          </div>
        )}
      </section>
    </main>
  );
}
