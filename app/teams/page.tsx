import { member } from "@/lib/auth";
import { roster, teamDirectory } from "@/lib/teams";
import { ManageTeam, TeamsView } from "@/components/teams";
import { PrivateSet } from "@/components/session";

export const metadata = { title: "Teams" };

export default async function Teams({
  searchParams,
}: {
  searchParams: Promise<{ team?: string }>;
}) {
  const user = await member();
  if (!user) return <PrivateSet home />;
  const [{ teams, admin }, params] = await Promise.all([
    teamDirectory(user.id),
    searchParams,
  ]);
  const active = params.team
    ? teams.find((t) => t.id === params.team)
    : teams[0];
  return (
    <TeamsView
      teams={teams}
      admin={admin}
      me={user.id}
      activeId={active?.id}
      selected={!!params.team}
    >
      {active && (
        <ManageTeam
          key={active.id}
          team={active}
          roster={await roster(active.id, user.id)}
          canManage={admin || active.owner === user.id}
          me={user.id}
        />
      )}
    </TeamsView>
  );
}
