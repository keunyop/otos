import { addVersion, likeLibrarySong, publishVersions } from "./library";
import { listeningUrl } from "./listening";
import { transaction, need, uuid, field } from "./db";
import { MAX_PAGES } from "./types";
import { prepare, verify, copyPage } from "./storage";
export type Input = Record<string, unknown>;
export async function mutate(action: string, b: Input, user: string) {
  if (action === "library-like")
    return likeLibrarySong(uuid(b.id), user, b.liked);
  if (action === "add-version") return addVersion(b, user);
  if (action === "prepare-version-photo")
    return prepare(user, null, b.mime, b.size, b.checksum, uuid(b.library));
  if (action === "verify-photo") {
    await verify(user, uuid(b.id));
    return {};
  }
  const set = uuid(b.set);
  if (action === "copy-photo") return copyPage(user, set, uuid(b.id));
  if (action === "prepare-photo")
    return prepare(user, set, b.mime, b.size, b.checksum);
  return transaction(async (c) => {
    const list =
      action === "create-setlist"
        ? null
        : (
            await c.query(
              `select s.owner,s.team_id,t.owner team_owner from otos.setlists s
         join otos.teams t on t.id=s.team_id
         join otos.team_members m on m.team_id=t.id and m.member=$2
         where s.id=$1 for update of s for share of t,m`,
              [set, user],
            )
          ).rows[0];
    if (action !== "create-setlist")
      need(list, 404, "This setlist is unavailable.");
    const managesSet = list?.owner === user || list?.team_owner === user;
    if (action === "create-setlist" || action === "edit-setlist") {
      const title = field(b.title, 160),
        date = field(b.date, 10);
      need(
        /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          !isNaN(Date.parse(date)) &&
          new Date(date).toISOString().startsWith(date),
        400,
        "Choose a valid service date.",
      );
      if (action === "create-setlist") {
        const team = uuid(b.team);
        need(
          (
            await c.query(
              "select 1 from otos.team_members where team_id=$1 and member=$2 for share",
              [team, user],
            )
          ).rowCount,
          403,
          "Join this team to create a setlist.",
        );
        await c.query(
          "insert into otos.setlists(id,owner,title,service_date,team_id) values($1,$2,$3,$4,$5) on conflict(id) do nothing",
          [set, user, title, date, team],
        );
        need(
          (
            await c.query(
              "select id from otos.setlists where id=$1 and owner=$2 and team_id=$3",
              [set, user, team],
            )
          ).rowCount,
          409,
          "Please start a new setlist.",
        );
      } else {
        need(
          managesSet,
          403,
          "Ask the setlist creator or team owner to edit it.",
        );
        await c.query(
          "update otos.setlists set title=$2,service_date=$3 where id=$1",
          [set, title, date],
        );
      }
      return { id: set };
    }
    if (action === "delete-setlist" || action === "move-song") {
      need(
        managesSet,
        403,
        "Ask the setlist creator or team owner to do that.",
      );
      if (action === "delete-setlist")
        await c.query("delete from otos.setlists where id=$1", [set]);
      else {
        const songs = (
          await c.query(
            "select id,position from otos.songs where setlist=$1 order by position",
            [set],
          )
        ).rows;
        const i = songs.findIndex((s) => s.id === uuid(b.song)),
          direction = b.direction;
        need(
          i >= 0 && (direction === 1 || direction === -1),
          400,
          "Choose a song to move.",
        );
        const next = songs[i + direction];
        if (next)
          await c.query(
            "update otos.songs set position=case when id=$1 then $3::int else $4::int end where id in ($1,$2)",
            [songs[i].id, next.id, next.position, songs[i].position],
          );
      }
      return {};
    }
    const id = uuid(b.song);
    const song = (
      await c.query(
        "select owner,library_id from otos.songs where id=$1 and setlist=$2",
        [id, set],
      )
    ).rows[0];
    if (action === "add-song" && song) {
      need(song.owner === user, 409, "Please start a new song.");
      return { id };
    }
    if (action !== "add-song") need(song, 404, "This song is unavailable.");
    if (action === "add-song" || action === "edit-song") {
      if (song)
        need(
          managesSet || song.owner === user,
          403,
          "Only the song or setlist creator can edit this song.",
        );
      const title = field(b.title, 160),
        description = field(b.description ?? "", 4000, false);
      const link = field(b.listeningUrl ?? "", 2048, false);
      const url = listeningUrl(link);
      need(!link || url, 400, "Enter a valid HTTPS listening link.");
      need(
        Array.isArray(b.pages) && b.pages.length <= MAX_PAGES,
        400,
        "Choose up to 16 photos per song.",
      );
      const pages = b.pages.map(uuid);
      need(new Set(pages).size === pages.length, 400, "A photo appears twice.");
      const eligible = await c.query(
        `select u.id from otos.uploads u left join otos.pages p on p.id=u.id where u.id=any($1::uuid[]) and u.setlist=$2 and u.verified and ((p.id is null and u.owner=$3) or p.song=$4) for update of u`,
        [pages, set, user, id],
      );
      need(
        eligible.rowCount === pages.length,
        400,
        "A photo is not ready. Retry the upload.",
      );
      let library = song?.library_id ?? (b.source ? uuid(b.source) : null);
      let linkId = null,
        chartId = null;
      if (!library) {
        need(
          b.visibility === undefined ||
            b.visibility === "public" ||
            b.visibility === "private",
          400,
          "Choose a song library.",
        );
        library = (
          await c.query(
            "insert into otos.library_songs(id,title,team_id) values(gen_random_uuid(),$1,$2) returning id",
            [title, b.visibility === "private" ? list.team_id : null],
          )
        ).rows[0].id;
        const original = await publishVersions(
          c,
          library,
          url,
          pages,
          "Original",
        );
        linkId = original.link;
        chartId = original.chart;
      } else {
        need(
          (
            await c.query(
              "select 1 from otos.library_songs where id=$1 and (team_id is null or team_id=$2)",
              [library, list.team_id],
            )
          ).rowCount,
          404,
          "Choose an available library song.",
        );
        // Only label an exact match. A changed link or page order is private to the date.
        const versions = (
          await c.query(
            `select (select id from otos.library_links where library_id=$1 and url=$2) link,
            (select ch.id from otos.library_charts ch where ch.library_id=$1 and
              array(select object_key from otos.library_pages where chart_id=ch.id order by position) =
              array(select u.object_key from unnest($3::uuid[]) with ordinality p(id,n)
                join otos.uploads u on u.id=p.id order by p.n) limit 1) chart`,
            [library, url, pages],
          )
        ).rows[0];
        linkId = versions.link;
        chartId = versions.chart;
      }
      if (!song)
        await c.query(
          `insert into otos.songs(id,setlist,owner,title,description,listening_url,library_id,link_id,chart_id,position)
           select $1,$2,$3,$4,$5,$6,$7,$8,$9,coalesce(max(position),0)+1 from otos.songs where setlist=$2`,
          [id, set, user, title, description, url, library, linkId, chartId],
        );
      else {
        await c.query(
          "update otos.songs set title=$2,description=$3,listening_url=$4,link_id=$5,chart_id=$6 where id=$1",
          [id, title, description, url, linkId, chartId],
        );
        await c.query(
          "delete from otos.uploads where id in(select id from otos.pages where song=$1) and not(id=any($2::uuid[]))",
          [id, pages],
        );
        await c.query("delete from otos.pages where song=$1", [id]);
      }
      await c.query(
        "insert into otos.pages(id,song,position) select photo,$1,n from unnest($2::uuid[]) with ordinality as a(photo,n)",
        [id, pages],
      );
      return { id };
    }
    if (action === "delete-song") {
      need(
        managesSet || song.owner === user,
        403,
        "Only the song or setlist creator can delete this song.",
      );
      await c.query(
        "delete from otos.uploads where id in(select id from otos.pages where song=$1)",
        [id],
      );
      await c.query("delete from otos.songs where id=$1", [id]);
    } else if (action === "like") {
      need(typeof b.liked === "boolean", 400, "Choose a like state.");
      if (b.liked)
        await c.query(
          "insert into otos.likes(song,member) values($1,$2) on conflict do nothing",
          [song.library_id, user],
        );
      else
        await c.query("delete from otos.likes where song=$1 and member=$2", [
          song.library_id,
          user,
        ]);
    } else if (action === "comment")
      await c.query(
        "insert into otos.comments(id,song,author,body) values($1,$2,$3,$4) on conflict(id) do nothing",
        [uuid(b.id), id, user, field(b.body, 2000)],
      );
    else if (action === "delete-comment")
      need(
        (
          await c.query(
            "delete from otos.comments where id=$1 and song=$2 and (author=$3 or $4)",
            [uuid(b.id), id, user, managesSet],
          )
        ).rowCount,
        403,
        "Only the comment or setlist creator can delete it.",
      );
    else need(false, 404, "This action is unavailable.");
    return {};
  });
}
