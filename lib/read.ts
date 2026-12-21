import { cache } from "react";
import { member } from "./auth";
import { rows } from "./db";
import type { Setlist, Song, Note } from "./types";
const summary =
  "select s.id,s.team_id,s.team_name,s.team_owner,s.owner,s.title,s.service_date::text as date,(select count(*)::int from otos.songs where setlist=s.id) as count from otos.member_sets s";
export const getNextSet = async (today: string, user: string, team: string) =>
  (
    await rows<Setlist>(
      summary +
        " where s.member=$2 and s.team_id=$3 and s.service_date >= $1 order by s.service_date,s.created_at,s.id limit 1",
      [today, user, team],
    )
  )[0];
export const getHome = (q: string, user: string, team: string) =>
  rows<Setlist>(
    summary +
      ` where s.member=$2 and s.team_id=$3 and ($1='' or strpos(lower(s.title),lower($1))>0
  or exists(select 1 from otos.songs t where t.setlist=s.id and strpos(lower(t.title),lower($1))>0))
  order by s.service_date desc,s.created_at desc,s.id`,
    [q, user, team],
  );
export const getSet = cache(async (id: string) => {
  if (
    !/^[0-9a-f-]{36}$/i.test(id) ||
    !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)
  )
    return null;
  const user = await member();
  if (!user) return null;
  return (
    (
      await rows<Setlist>(summary + " where s.id=$1 and s.member=$2", [
        id,
        user.id,
      ])
    )[0] ?? null
  );
});
export const getSongs = (set: string, member: string) =>
  rows<Song>(
    `select s.id,s.library_id,s.title,s.description,s.listening_url,s.owner,s.link_id,s.chart_id,l.label link_label,c.label chart_label,
 array(select p.id::text from otos.pages p where p.song=s.id order by p.position) pages,
 (select jsonb_object_agg(p.id,jsonb_build_array(u.width,u.height)) from otos.pages p join otos.uploads u on u.id=p.id where p.song=s.id) page_sizes,
 (select count(*)::int from otos.likes where song=s.library_id) likes,
 exists(select 1 from otos.likes where song=s.library_id and member=$2) liked from otos.songs s
 join otos.member_sets ms on ms.id=s.setlist and ms.member=$2
 left join otos.library_links l on l.id=s.link_id left join otos.library_charts c on c.id=s.chart_id
 where s.setlist=$1 order by s.position`,
    [set, member],
  );
export const getNotes = (song: string, user: string) =>
  rows<Note>(
    'select c.id,c.author,coalesce(u."displayName",u.name) as name,c.body from otos.comments c join otos."user" u on u.id=c.author join otos.songs s on s.id=c.song join otos.member_sets ms on ms.id=s.setlist and ms.member=$2 where c.song=$1 order by c.created_at,c.id',
    [song, user],
  );
