import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { getLibrarySong } from "@/lib/library";
import { member } from "@/lib/auth";
import { LikeButton } from "@/components/like-button";
import { Sheets } from "@/components/song-tools";
import { Listen } from "@/components/listen";
export default async function LibrarySongPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const song = await getLibrarySong(id, (await member())?.id);
  if (!song) notFound();
  return (
    <main className="songPage" key={id}>
      <Link className="back" href="/songs">
        <ChevronLeft /> Song library
      </Link>
      <h1>{song.title}</h1>
      {song.listening_url && (
        <Listen url={song.listening_url} title={song.title} />
      )}
      <Sheets song={song} />
      <LikeButton id={id} liked={song.liked} likes={song.likes} />
    </main>
  );
}
