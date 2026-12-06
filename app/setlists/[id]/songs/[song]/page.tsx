import { notFound } from "next/navigation";
import Link from "next/link";
import { Listen } from "@/components/listen";
import { Recorder } from "@/components/recorder";
import { ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { getSet, getSongs, getNotes } from "@/lib/read";
import { member } from "@/lib/auth";
import { Discussion, Sheets } from "@/components/song-tools";
import { DeleteButton } from "@/components/set-actions";
export default async function SongPage({
  params,
}: {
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
  const manage = user?.id === song.owner || user?.id === list.owner;
  return (
    <main className="songPage">
      <Link className="back" href={"/setlists/" + id}>
        <ChevronLeft />
        {list.title}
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
      <h1>{song.title}</h1>
      {song.description && <p className="description">{song.description}</p>}
      {song.listening_url && (
        <Listen key={song.id} url={song.listening_url} title={song.title} />
      )}
      {manage && (
        <Link
          className="textBtn"
          href={"/setlists/" + id + "/songs/" + key + "/edit#listening-link"}
        >
          {song.listening_url ? "Edit listening link" : "Add listening link"}
        </Link>
      )}
      <Sheets key={song.id} song={song} />
      <Recorder key={song.id} song={song.id} title={song.title} />
      <Discussion
        set={id}
        song={song}
        notes={await getNotes(song.id)}
        owner={list.owner}
      />
      {manage && (
        <details className="manage">
          <summary>Manage song</summary>
          <div className="actions">
            <Link
              className="outline"
              href={"/setlists/" + id + "/songs/" + key + "/edit"}
            >
              <Pencil />
              Edit song
            </Link>
            <DeleteButton
              what="song"
              data={{ set: id, song: key }}
              destination={"/setlists/" + id}
            />
          </div>
        </details>
      )}
    </main>
  );
}
