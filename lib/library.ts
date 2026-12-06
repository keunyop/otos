import { need, rows } from "./db";
export type LibrarySong = {
  id: string;
  title: string;
  listening_url: string | null;
  pages: string[];
  page_sizes?: Record<string, [number, number]> | null;
  likes: number;
};
const entry = `select s.id,s.title,s.listening_url,
  array(select p.id from otos.library_pages p where p.library_id=s.id order by p.position) pages,
  (select count(*)::int from otos.likes where song=s.id) likes`;
export function searchSongs(query: string, offset: number, limit: number) {
  return rows<LibrarySong>(
    entry +
      ` from otos.library_songs s where strpos(lower(s.title),lower($1))>0
    order by lower(s.title),s.id limit $2 offset $3`,
    [query, limit, offset],
  );
}
export async function getLibrarySong(id: string, user?: string) {
  if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) return null;
  return (
    await rows<LibrarySong & { liked: boolean }>(
      entry +
        `,(select jsonb_object_agg(p.id,jsonb_build_array(p.width,p.height)) from otos.library_pages p where p.library_id=s.id) page_sizes,exists(select 1 from otos.likes where song=s.id and member=$2) liked from otos.library_songs s where s.id=$1`,
      [id, user ?? null],
    )
  )[0];
}
export async function likeLibrarySong(
  id: string,
  member: string,
  liked: unknown,
) {
  need(typeof liked === "boolean", 400, "Choose a like state.");
  if (liked) {
    const result = await rows(
      `with song as (select id from otos.library_songs where id=$1),
      vote as (insert into otos.likes(song,member) select id,$2 from song on conflict do nothing)
      select id from song`,
      [id, member],
    );
    need(result.length, 404, "This song is unavailable.");
  } else
    await rows("delete from otos.likes where song=$1 and member=$2", [
      id,
      member,
    ]);
  return {};
}
