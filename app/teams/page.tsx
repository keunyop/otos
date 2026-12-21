import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { member } from "@/lib/auth";
import { teamsFor, managedTeams, roster } from "@/lib/teams";
import { JoinTeam, ManageTeam } from "@/components/teams";
import { PrivateSet } from "@/components/session";

export default async function Teams({
  searchParams,
}: {
  searchParams: Promise<{ team?: string }>;
}) {
  const user = await member();
  if (!user) return <PrivateSet home />;
  const [mine, all, params] = await Promise.all([
    teamsFor(user.id),
    managedTeams(user.id),
    searchParams,
  ]);
  const teams = all.length ? all : mine;
  const active = teams.find((t) => t.id === params.team) ?? teams[0];
  const joined = mine.some((t) => t.id === active?.id);
  return (
    <main className="narrow">
      <Link className="back" href={joined ? "/?team=" + active.id : "/"}>
        <ChevronLeft /> Setlists
      </Link>
      <h1>{all.length ? "All teams" : "Your teams"}</h1>
      {all.length > 0 && (
        <p>You can manage every team. Join a team to see its setlists.</p>
      )}
      {teams.length > 1 && (
        <nav aria-label="Manage teams" className="actions teamNav">
          {teams.map((t) => (
            <Link
              className={active.id === t.id ? "primary" : "outline"}
              aria-current={active.id === t.id ? "page" : undefined}
              key={t.id}
              href={"/teams?team=" + t.id}
            >
              {t.name}
            </Link>
          ))}
        </nav>
      )}
      {active && (
        <ManageTeam
          key={active.id}
          team={active}
          roster={await roster(active.id, user.id)}
          canManage={!!all.length || active.owner === user.id}
          me={user.id}
          joined={joined}
        />
      )}
      <JoinTeam />
    </main>
  );
}
