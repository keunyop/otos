import { notFound } from "next/navigation";
import Link from "next/link";
import { Listen } from "@/components/listen";
import type { CloudTake } from "@/components/cloud-recordings";
import { Recorder } from "@/components/recorder";
import { ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { getSet, getSongs, getNotes } from "@/lib/read";
import { member } from "@/lib/auth";
import { Discussion, Sheets } from "@/components/song-tools";
import { rows } from "@/lib/db";
export default async function SongPage({
  params,
  searchParams,
}: {
  searchParams: Promise<{ reader?: string }>;
  params: Promise<{ id: string; song: string }>;
}) {
  const { id, song: key } = await params,
    list = await getSet(id);
  if (!list) notFound();
  const user = await member(),
    songs = await getSongs(id, user?.id),
    index = songs.findIndex((s) => s.id === key),
    song = songs[index];
  if (!song) notFound();
  const cloud = user
    ? await rows<CloudTake>(
        `select r.id,r.owner,r.created_at,coalesce(u."displayName",u.name) as uploader from otos.recordings r join otos."user" u on u.id=r.owner where r.song=$1 and r.verified order by r.created_at desc`,
        [song.id],
      )
    : [];
  const { reader } = await searchParams;
  const manage = user?.id === song.owner || user?.id === list.owner;
  return (
    <main className="songPage" key={song.id}>
      <div className="songToolbar">
        <Link className="back" href={"/setlists/" + id}>
          <ChevronLeft />
          <span>{list.title}</span>
        </Link>
        <nav className="songNav" aria-label="Setlist navigation">
          {index > 0 ? (
            <Link
              className="icon"
              aria-label={"Previous song: " + songs[index - 1].title}
              href={"/setlists/" + id + "/songs/" + songs[index - 1].id}
            >
              <ChevronLeft />
            </Link>
          ) : (
            <button disabled className="icon" aria-label="Previous song">
              <ChevronLeft />
            </button>
          )}
          <div className="kicker">
            Song {index + 1} of {songs.length}
          </div>
          {index + 1 < songs.length ? (
            <Link
              className="icon"
              aria-label={"Next song: " + songs[index + 1].title}
              href={"/setlists/" + id + "/songs/" + songs[index + 1].id}
            >
              <ChevronRight />
            </Link>
          ) : (
            <button disabled className="icon" aria-label="Next song">
              <ChevronRight />
            </button>
          )}
        </nav>
      </div>
      <div className="editTitle">
        <h1>{song.title}</h1>
        {manage && (
          <Link
            className="icon"
            aria-label="Edit song"
            href={"/setlists/" + id + "/songs/" + key + "/edit"}
          >
            <Pencil />
          </Link>
        )}
      </div>
      {song.description && <p className="description">{song.description}</p>}
      {song.listening_url && (
        <Listen url={song.listening_url} title={song.title} />
      )}
      <Sheets
        song={song}
        entry={typeof reader === "string" ? reader : undefined}
        previousSong={
          songs[index - 1] && `/setlists/${id}/songs/${songs[index - 1].id}`
        }
        nextSong={
          songs[index + 1] && `/setlists/${id}/songs/${songs[index + 1].id}`
        }
      />
      <Recorder cloud={cloud} song={song.id} title={song.title} />
      <Discussion
        set={id}
        song={song}
        notes={await getNotes(song.id)}
        owner={list.owner}
      />
    </main>
  );
}
