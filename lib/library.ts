import { rows } from "./db";
export type LibrarySong = {
  id: string;
  setlist: string;
  title: string;
  description: string;
  listening_url: string | null;
  pages: string[];
  service: string;
};
export async function searchSongs(
  query: string,
  offset: number,
  limit: number,
) {
  return rows<LibrarySong>(
    `select matches.*,array(select p.id from otos.pages p where p.song=matches.id order by position) pages from (
    select distinct on (coalesce(s.library_id,s.id), s.title) s.id,s.setlist,s.title,s.description,s.listening_url,l.title as service
    from otos.songs s join otos.setlists l on l.id=s.setlist
    where strpos(lower(s.title),lower($1))>0
    order by coalesce(s.library_id,s.id), s.title,(s.id=s.library_id) desc,l.service_date desc,s.id
  ) matches order by lower(title),id limit $2 offset $3`,
    [query, limit, offset],
  );
}
