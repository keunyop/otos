import { notFound } from "next/navigation";
import Link from "next/link";
import { ChevronLeft, Pencil } from "lucide-react";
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
      <div className="kicker">
        Song {index + 1} of {songs.length}
      </div>
      <h1>{song.title}</h1>
      {song.description && <p className="description">{song.description}</p>}
      <Sheets song={song} />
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
