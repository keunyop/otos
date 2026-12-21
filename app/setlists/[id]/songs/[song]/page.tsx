import { PrivateSet } from "@/components/session";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Listen } from "@/components/listen";
import type { CloudTake } from "@/components/cloud-recordings";
import { Recorder } from "@/components/recorder";
import {
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  Mic,
  Pencil,
  BookOpen,
} from "lucide-react";
import { getSet, getSongs, getNotes } from "@/lib/read";
import { member } from "@/lib/auth";
import { isPracticeAiEnabled } from "@/lib/practice-config";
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
  const user = await member();
  if (!user) return <PrivateSet />;
  if (!list) notFound();
  const songs = await getSongs(id, user.id),
    index = songs.findIndex((s) => s.id === key),
    song = songs[index];
  if (!song) notFound();
  const cloud = user
    ? await rows<Omit<CloudTake, "recordedAt"> & { created_at: Date }>(
        `select r.id,r.owner,r.created_at,coalesce(u."displayName",u.name) as uploader from otos.recordings r join otos."user" u on u.id=r.owner join otos.songs s on s.id=r.song join otos.member_sets ms on ms.id=s.setlist and ms.member=$2 where r.song=$1 and r.verified order by r.created_at desc`,
        [song.id, user.id],
      )
    : [];
  const { reader } = await searchParams;
  const notes = await getNotes(song.id, user.id);
  const manage =
    user?.id === song.owner ||
    user.id === list.owner ||
    user.id === list.team_owner;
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
      {(song.link_label || song.chart_label) && (
        <p className="teamPrivacy">
          {[
            song.link_label && "Listen · " + song.link_label,
            song.chart_label && "Chart · " + song.chart_label,
          ]
            .filter(Boolean)
            .join("   /   ")}
        </p>
      )}
      {song.description && <p className="description">{song.description}</p>}
      <nav className="practiceLinks" aria-label="On this song">
        {song.pages.length ? (
          <a href="#sheets">
            <BookOpen />
            Sheets
          </a>
        ) : (
          manage && (
            <Link href={`/setlists/${id}/songs/${key}/edit#sheet-music`}>
              <BookOpen />
              Add sheets
            </Link>
          )
        )}
        <a href="#practice">
          <Mic />
          Practice
        </a>
        <a href="#comments">
          <MessageCircle />
          Comments ({notes.length})
        </a>
      </nav>
      {song.listening_url && (
        <Listen url={song.listening_url} title={song.title} />
      )}
      <Sheets
        song={song}
        entry={typeof reader === "string" ? reader : undefined}
        position={index}
        order={songs.map((s) => ({
          title: s.title,
          href: `/setlists/${id}/songs/${s.id}`,
        }))}
      />
      <Recorder
        cloud={cloud.map(({ created_at, ...take }) => ({
          ...take,
          recordedAt: created_at.toLocaleString("en-CA", {
            timeZone: "America/Vancouver",
            dateStyle: "medium",
            timeStyle: "short",
          }),
        }))}
        song={song.id}
        title={song.title}
        aiReady={isPracticeAiEnabled()}
      />
      <Discussion
        set={id}
        song={song}
        notes={notes}
        owner={user.id === list.team_owner ? user.id : list.owner}
      />
      <nav className="songFooter" aria-label="Continue through setlist">
        <Link className="back" href={"/setlists/" + id}>
          <ChevronLeft />
          Setlist
        </Link>
        {songs[index + 1] && (
          <Link href={`/setlists/${id}/songs/${songs[index + 1].id}`}>
            <span>
              <small>Next song</small>
              {songs[index + 1].title}
            </span>
            <ChevronRight />
          </Link>
        )}
      </nav>
    </main>
  );
}
