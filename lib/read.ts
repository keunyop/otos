import { cache } from "react";
import { rows } from "./db";
import type { Setlist, Song, Note } from "./types";
const summary =
  "select s.id,s.owner,s.title,s.service_date::text as date,(select count(*)::int from otos.songs where setlist=s.id) as count from otos.setlists s";
export const getHome = () =>
  rows<Setlist>(summary + " order by s.service_date,s.created_at");
export const getSet = cache(async (id: string) => {
  if (
    !/^[0-9a-f-]{36}$/i.test(id) ||
    !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)
  )
    return null;
  return (await rows<Setlist>(summary + " where s.id=$1", [id]))[0] ?? null;
});
export const getSongs = (set: string, member?: string) =>
  rows<Song>(
    `select s.id,s.title,s.description,s.listening_url,s.owner,
 array(select p.id::text from otos.pages p where p.song=s.id order by p.position) pages,
 (select count(*)::int from otos.likes where song=s.id) likes,
 exists(select 1 from otos.likes where song=s.id and member=$2) liked from otos.songs s where s.setlist=$1 order by position`,
    [set, member ?? null],
  );
export const getNotes = (song: string) =>
  rows<Note>(
    'select c.id,c.author,u.name,c.body from otos.comments c join otos."user" u on u.id=c.author where c.song=$1 order by c.created_at,c.id',
    [song],
  );
