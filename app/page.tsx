import Link from "next/link";
import { ArrowUpRight, CalendarDays, ArrowRight, Music2 } from "lucide-react";
import { getHome } from "@/lib/read";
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
export default async function Home() {
  const all = await getHome(),
    today = vancouverToday(),
    future = all.filter((s) => s.date >= today),
    past = all.filter((s) => s.date < today).reverse(),
    next = future[0];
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
      {future.length > 1 && (
        <section>
          <h2 className="sectionTitle">Coming up</h2>
          <Index items={future.slice(1)} />
        </section>
      )}
      <section>
        <h2 className="sectionTitle">Past setlists</h2>
        {past.length ? (
          <Index items={past} />
        ) : (
          <div className="archiveEmpty">
            <Music2 />
            <p>No past setlists yet.</p>
          </div>
        )}
      </section>
    </main>
  );
}
