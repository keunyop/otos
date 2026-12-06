import Link from "next/link";
import { ArrowUpRight, CalendarDays, ArrowRight, Music2 } from "lucide-react";
import { getHome, getNextSet } from "@/lib/read";
import { longDate, vancouverToday, type Setlist } from "@/lib/types";
import { SetForm } from "@/components/set-actions";
function Index({ items }: { items: Setlist[] }) {
  return (
    <ul className="index">
      {items.map((s) => (
        <li key={s.id}>
          <Link href={"/setlists/" + s.id}>
            <div>
              <small>{longDate(s.date)}</small>
              <strong>{s.title}</strong>
            </div>
            <span>
              {s.count} {s.count === 1 ? "song" : "songs"} <ArrowRight />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
function Mixer() {
  return (
    <div className="mixer" aria-hidden="true">
      {[40, 68, 28, 76, 50, 32, 65].map((p, i) => (
        <i key={i} style={{ "--pos": p + "%" } as React.CSSProperties} />
      ))}
    </div>
  );
}
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const q = String((await searchParams).q ?? "")
    .trim()
    .slice(0, 160);
  const [next, all] = await Promise.all([
    getNextSet(vancouverToday()),
    getHome(q),
  ]);
  return (
    <main>
      <div className="pageTitle">
        <h1>Setlists</h1>
        <div className="actions">
          <Link className="outline" href="/songs">
            Song library
          </Link>
          <SetForm />
        </div>
      </div>
      <section className="featured">
        <div className="featuredText">
          <div className="kicker">
            <CalendarDays size={17} />
            Next up
          </div>
          {next ? (
            <>
              <h2>
                <Link href={"/setlists/" + next.id}>{next.title}</Link>
              </h2>
              <p>
                {longDate(next.date)} · {next.count}{" "}
                {next.count === 1 ? "song" : "songs"}
              </p>
              <Link className="darkButton" href={"/setlists/" + next.id}>
                Open setlist <ArrowUpRight />
              </Link>
            </>
          ) : (
            <>
              <h2>No upcoming setlists</h2>
              <p>
                Your next service will appear here once a setlist is created.
              </p>
            </>
          )}
        </div>
        <Mixer />
      </section>
      <section aria-labelledby="all-setlists">
        <h2 className="sectionTitle" id="all-setlists">
          All setlists
        </h2>
        <form role="search" action="/#all-setlists" className="setSearch">
          <label htmlFor="set-query">Search by setlist or song title</label>
          <div>
            <input
              id="set-query"
              name="q"
              type="search"
              defaultValue={q}
              maxLength={160}
            />
            <button className="primary">Search</button>
          </div>
          {q && (
            <Link className="textBtn" href="/#all-setlists">
              Clear search
            </Link>
          )}
        </form>
        {all.length ? (
          <Index items={all} />
        ) : (
          <div className="archiveEmpty">
            <Music2 />
            <p>{q ? "No setlists match your search." : "No setlists yet."}</p>
          </div>
        )}
      </section>
    </main>
  );
}
