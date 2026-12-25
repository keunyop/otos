import "server-only";
import { randomBytes, createHash } from "node:crypto";
import { field, need, rows, transaction, uuid } from "./db";
import type { Team, TeamSummary, Teammate } from "./types";

export function teamsFor(user: string) {
  return rows<Team>(
    `select t.id,t.name,t.owner from otos.teams t
     join otos.team_members m on m.team_id=t.id where m.member=$1
     order by m.joined_at,t.id`,
    [user],
  );
}
export async function teamDirectory(user: string) {
  const [{ admin }] = await rows<{ admin: boolean }>(
    "select exists(select 1 from otos.platform_admins where member=$1) admin",
    [user],
  );
  const teams = await rows<TeamSummary>(
    `select t.id,t.name,t.owner,m.member is not null joined,
       (select count(*)::int from otos.team_members where team_id=t.id) as size,
       ($2 or t.owner=$1) and t.invite_hash is not null and t.invite_until>now() invited
     from otos.teams t left join otos.team_members m on m.team_id=t.id and m.member=$1
     where $2 or m.member is not null
     order by joined desc,lower(t.name),t.id`,
    [user, admin],
  );
  return { teams, admin };
}
export function roster(team: string, user: string) {
  return rows<Teammate>(
    `select u.id,coalesce(u."displayName",u.name) name from otos.team_members m
     join otos."user" u on u.id=m.member
     where m.team_id=$1 and (exists(select 1 from otos.team_members where team_id=$1 and member=$2)
       or exists(select 1 from otos.platform_admins where member=$2))
     order by (m.member=(select owner from otos.teams where id=$1)) desc,m.joined_at,u.id`,
    [team, user],
  );
}
export async function requireSet(set: string, user: string) {
  const result = await rows(
    "select 1 from otos.member_sets where id=$1 and member=$2",
    [set, user],
  );
  need(result.length, 404, "This setlist is unavailable.");
}

function digest(code: string) {
  return createHash("sha256").update(code).digest("hex");
}

export function teamAction(
  action: string,
  b: Record<string, unknown>,
  user: string,
) {
  return transaction(async (c) => {
    if (action === "create-team") {
      const {
        rows: [team],
      } = await c.query(
        "insert into otos.teams(name,owner) values($1,$2) returning id",
        [field(b.name, 80), user],
      );
      await c.query(
        "insert into otos.team_members(team_id,member) values($1,$2)",
        [team.id, user],
      );
      return { id: team.id };
    }
    if (action === "join-team") {
      const hash = digest(field(b.code, 64));
      const {
        rows: [team],
      } = await c.query(
        `select id from otos.teams where invite_hash=$1 and invite_until>now() for update`,
        [hash],
      );
      need(
        team,
        400,
        "That code is invalid or expired. Ask the team owner for a new one.",
      );
      need(
        b.team === undefined || team.id === b.team,
        400,
        "This code is for a different team. Check the invite and try again.",
      );
      const result = await c.query(
        "insert into otos.team_members(team_id,member) values($1,$2) on conflict do nothing",
        [team.id, user],
      );
      need(result.rowCount, 409, "You already belong to this team.");
      await c.query(
        "update otos.teams set invite_hash=null,invite_until=null where id=$1",
        [team.id],
      );
      return { id: team.id };
    }
    const id = uuid(b.team);
    const {
      rows: [team],
    } = await c.query(
      `select t.owner,exists(select 1 from otos.platform_admins where member=$2) as admin,
       exists(select 1 from otos.team_members where team_id=t.id and member=$2) as joined
       from otos.teams t where t.id=$1 for update of t`,
      [id, user],
    );
    need(team && (team.joined || team.admin), 404, "This team is unavailable.");
    if (action === "select-team" || action === "leave-team")
      need(team.joined, 403, "Join this team first.");
    if (action === "select-team") return { id };
    if (action !== "leave-team")
      need(
        team.owner === user || team.admin,
        403,
        "Ask the team owner to make this change.",
      );
    if (action === "invite-team" || action === "revoke-team") {
      const code =
        action === "invite-team" ? randomBytes(16).toString("base64url") : null;
      await c.query(
        "update otos.teams set invite_hash=$2,invite_until=now()+interval '24 hours' where id=$1",
        [id, code && digest(code)],
      );
      return { code };
    }
    if (action === "rename-team") {
      await c.query("update otos.teams set name=$2 where id=$1", [
        id,
        field(b.name, 80),
      ]);
      return {};
    }
    const target = action === "leave-team" ? user : field(b.member, 128);
    need(
      target !== team.owner,
      400,
      "Transfer ownership before leaving the team.",
    );
    if (action === "transfer-team") {
      const result = await c.query(
        `update otos.teams set owner=$2,invite_hash=null,invite_until=null
         where id=$1 and exists(select 1 from otos.team_members where team_id=$1 and member=$2)`,
        [id, target],
      );
      need(result.rowCount, 404, "Choose a current member.");
    } else {
      need(
        action === "leave-team" || action === "remove-team",
        404,
        "Unknown team action.",
      );
      const result = await c.query(
        "delete from otos.team_members where team_id=$1 and member=$2",
        [id, target],
      );
      need(result.rowCount, 404, "This member has already left.");
    }
    return {};
  });
}
