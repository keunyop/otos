import { likeLibrarySong } from "./library";
import { listeningUrl } from "./listening";
import { transaction, need, uuid, field } from "./db";
import { MAX_PAGES } from "./types";
import { prepare, verify, copyPage } from "./storage";
export type Input = Record<string, unknown>;
export async function mutate(action: string, b: Input, user: string) {
  if (action === "library-like")
    return likeLibrarySong(uuid(b.id), user, b.liked);
  const set = uuid(b.set);
  if (action === "copy-photo") return copyPage(user, set, uuid(b.id));
  if (action === "prepare-photo")
    return prepare(user, set, b.mime, b.size, b.checksum);
  if (action === "verify-photo") {
    await verify(user, uuid(b.id));
    return {};
  }
  return transaction(async (c) => {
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
        await c.query(
          "insert into otos.setlists(id,owner,title,service_date) values($1,$2,$3,$4) on conflict(id) do nothing",
          [set, user, title, date],
        );
        need(
          (
            await c.query(
              "select id from otos.setlists where id=$1 and owner=$2",
              [set, user],
            )
          ).rowCount,
          409,
          "Please start a new setlist.",
        );
      } else
        need(
          (
            await c.query(
              "update otos.setlists set title=$3,service_date=$4 where id=$1 and owner=$2",
              [set, user, title, date],
            )
          ).rowCount,
          403,
          "Only the setlist creator can edit it.",
        );
      return { id: set };
    }
    const list = (
      await c.query("select owner from otos.setlists where id=$1 for update", [
        set,
      ])
    ).rows[0];
    need(list, 404, "This setlist is unavailable.");
    const managesSet = list.owner === user;
    if (action === "delete-setlist" || action === "move-song") {
      need(managesSet, 403, "Only the setlist creator can do that.");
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
      if (!song)
        await c.query(
          "insert into otos.songs(id,setlist,owner,title,description,listening_url,library_id,position) select $1,$2,$3,$4,$5,$6,coalesce($7::uuid,$1),coalesce(max(position),0)+1 from otos.songs where setlist=$2",
          [
            id,
            set,
            user,
            title,
            description,
            url,
            b.source ? uuid(b.source) : null,
          ],
        );
      else {
        await c.query(
          "update otos.songs set title=$2,description=$3,listening_url=case when $5 then $4 else listening_url end where id=$1",
          [id, title, description, url, b.listeningUrl !== undefined],
        );
        await c.query(
          "delete from otos.library_pages where library_id=$1 and not(id=any($2::uuid[]))",
          [id, pages],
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
