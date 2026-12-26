import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { getLibrarySong } from "@/lib/library";
import { member } from "@/lib/auth";
import { LikeButton } from "@/components/like-button";
import { LibraryVersions } from "@/components/versions";
export default async function LibrarySongPage({
  params,
  searchParams,
}: {
  searchParams: Promise<{ link?: string; chart?: string }>;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { link, chart } = await searchParams;
  const song = await getLibrarySong(id, (await member())?.id);
  if (!song) notFound();
  return (
    <main className="songPage" key={id}>
      <Link
        className="back"
        href={song.team_id ? "/songs?team=" + song.team_id : "/songs"}
      >
        <ChevronLeft /> {song.team_id ? "Private library" : "Song library"}
      </Link>
      <h1>{song.title}</h1>
      <LibraryVersions
        key={[id, link, chart].join("/")}
        song={song}
        selectedLink={link}
        selectedChart={chart}
      />
      <LikeButton id={id} liked={song.liked} likes={song.likes} />
    </main>
  );
}
