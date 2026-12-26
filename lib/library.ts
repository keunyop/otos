import type { PoolClient } from "pg";
import { field, need, rows, uuid, Problem, transaction } from "./db";
import { listeningUrl } from "./listening";
import { MAX_PAGES } from "./types";

export type LibrarySong = {
  id: string;
  title: string;
  team_id: string | null;
  team_name: string | null;
  links: { id: string; label: string; url: string }[];
  charts: { id: string; label: string; pages: string[] }[];
  page_sizes?: Record<string, [number, number]> | null;
  likes: number;
};
const entry = `select s.id,s.title,s.team_id,
  (select name from otos.teams where id=s.team_id) team_name,
  coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'label',l.label,'url',l.url) order by l.created_at,l.id)
    from otos.library_links l where l.library_id=s.id),'[]') links,
  coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'label',c.label,'pages',
    array(select p.id from otos.library_pages p where p.chart_id=c.id order by p.position)) order by c.created_at,c.id)
    from otos.library_charts c where c.library_id=s.id),'[]') charts,
  (select count(*)::int from otos.likes where song=s.id) likes`;

export async function publishVersions(
  c: PoolClient,
  library: string,
  url: string | null,
  pages: string[],
  label: string,
) {
  let link = null,
    chart = null;
  try {
    if (url) {
      link = (
        await c.query(
          "insert into otos.library_links(library_id,label,url) values($1,$2,$3) returning id",
          [library, label, url],
        )
      ).rows[0].id;
    }
    if (pages.length) {
      chart = (
        await c.query(
          "insert into otos.library_charts(library_id,label) values($1,$2) returning id",
          [library, label],
        )
      ).rows[0].id;
      const result = await c.query(
        `insert into otos.library_pages(id,library_id,chart_id,position,object_key,mime,size,checksum,width,height)
         select gen_random_uuid(),$1,$2,p.n,u.object_key,u.mime,u.size,u.checksum,u.width,u.height
         from unnest($3::uuid[]) with ordinality p(id,n) join otos.uploads u on u.id=p.id where u.verified`,
        [library, chart, pages],
      );
      need(
        result.rowCount === pages.length,
        400,
        "Check the photos and try again.",
      );
    }
  } catch (e) {
    if ((e as { code?: string }).code === "23505")
      throw new Problem(
        409,
        "That version name or link already exists. Choose another.",
      );
    throw e;
  }
  return { link, chart };
}

export function addVersion(b: Record<string, unknown>, user: string) {
  const library = uuid(b.library),
    label = field(b.label, 80);
  const raw = field(b.listeningUrl ?? "", 2048, false),
    url = listeningUrl(raw);
  need(!raw || url, 400, "Enter a valid HTTPS listening link.");
  need(
    Array.isArray(b.pages) && b.pages.length <= MAX_PAGES,
    400,
    "Choose up to 16 pages.",
  );
  const pages = b.pages.map(uuid);
  need(url || pages.length, 400, "Add a listening link, a chart or both.");
  return transaction(async (c) => {
    need(
      (
        await c.query(
          "select 1 from otos.visible_library_songs($2) where id=$1",
          [library, user],
        )
      ).rowCount,
      404,
      "This library song is unavailable.",
    );
    const drafts = await c.query(
      "select id from otos.uploads where library_draft=$1 and owner=$2 and verified and id=any($3::uuid[]) for update",
      [library, user, pages],
    );
    need(
      drafts.rowCount === pages.length,
      400,
      "Choose your verified photos for this song.",
    );
    const ids = await publishVersions(c, library, url, pages, label);
    await c.query("delete from otos.uploads where id=any($1::uuid[])", [pages]);
    return ids;
  });
}

export function searchSongs(
  query: string,
  offset: number,
  limit: number,
  scope?: { user: string; team: string; includePublic: boolean },
) {
  return rows<LibrarySong>(
    entry +
      ` from otos.visible_library_songs($4) s
        where (s.team_id=$5 or ($6 and s.team_id is null))
          and strpos(lower(s.title),lower($1))>0
        order by (lower(s.title)=lower($1)) desc,s.team_id is null,lower(s.title),s.id
        limit $2 offset $3`,
    [
      query,
      limit,
      offset,
      scope?.user ?? null,
      scope?.team ?? null,
      scope?.includePublic ?? true,
    ],
  );
}
export async function getLibrarySong(id: string, user?: string) {
  if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) return null;
  return (
    await rows<LibrarySong & { liked: boolean }>(
      entry +
        `,(select jsonb_object_agg(p.id,jsonb_build_array(p.width,p.height)) from otos.library_pages p where p.library_id=s.id) page_sizes,
          exists(select 1 from otos.likes where song=s.id and member=$2) liked
          from otos.visible_library_songs($2) s where s.id=$1`,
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
  const result = await rows(
    `with song as (select id from otos.visible_library_songs($2) where id=$1),
      vote as (insert into otos.likes(song,member) select id,$2 from song where $3 on conflict do nothing),
      unvote as (delete from otos.likes where song in (select id from song) and member=$2 and not $3)
     select id from song`,
    [id, member, liked],
  );
  need(result.length, 404, "This song is unavailable.");
  return {};
}
