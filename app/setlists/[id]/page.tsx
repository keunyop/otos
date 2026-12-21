import { PrivateSet } from "@/components/session";
import { PrintSheets } from "@/components/print-sheets";
import { Playlist } from "@/components/playlist";
import { notFound } from "next/navigation";
import Link from "next/link";
import { CalendarDays, ChevronLeft, BookOpen } from "lucide-react";
import type { Metadata } from "next";
import { getSet, getSongs } from "@/lib/read";
import { longDate } from "@/lib/types";
import { member } from "@/lib/auth";
import { SongOrder } from "@/components/song-order";
import { SetForm, Share } from "@/components/set-actions";
type Props = { params: Promise<{ id: string }> };
// Team links follow the branded domain, independently of the auth origin.
const shareOrigin = "https://okos-khaki.vercel.app";
const setlistShareUrl = (id: string) =>
  new URL("/setlists/" + encodeURIComponent(id), shareOrigin).href;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const list = await getSet((await params).id);
  if (!list) return { title: "Setlist unavailable" };
  const title = list.title + " · " + longDate(list.date),
    url = setlistShareUrl(list.id);
  return {
    title,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      siteName: "okos",
      title,
      description: "View the song order and sheet music.",
      url,
      images: [
        {
          url: new URL("/share-image", shareOrigin).href,
          width: 1200,
          height: 630,
          alt: "okos · One King! One Sound~",
        },
      ],
    },
  };
}
export default async function SetPage({ params }: Props) {
  const list = await getSet((await params).id);
  const user = await member();
  if (!user) return <PrivateSet />;
  if (!list) notFound();
  const songs = await getSongs(list.id, user.id),
    manager = user.id === list.owner || user.id === list.team_owner;
  return (
    <main>
      <div className="songToolbar">
        <Link href={"/?team=" + list.team_id} className="back">
          <ChevronLeft /> Setlists
        </Link>
        <Share url={setlistShareUrl(list.id)} title={list.title} />
      </div>
      <header className="setHeader">
        <div className="kicker">
          <CalendarDays size={16} />
          {longDate(list.date)}
        </div>
        <p className="teamPrivacy">{list.team_name} · Members only</p>
        <div className="editTitle">
          <h1>{list.title}</h1>
          {manager && <SetForm list={list} />}
        </div>
        {songs.length > 0 && (
          <Playlist
            start={
              <Link
                className="primary"
                href={`/setlists/${list.id}/songs/${songs[0].id}?reader=full-first`}
              >
                <BookOpen /> Start set
              </Link>
            }
            print={
              <PrintSheets wholeSet pages={songs.flatMap((song) => song.pages)} />
            }
            tracks={songs.flatMap((s) =>
              s.listening_url
                ? [{ id: s.id, title: s.title, url: s.listening_url }]
                : [],
            )}
          />
        )}
      </header>
      <SongOrder
        set={list.id}
        manager={manager}
        songs={songs.map((s) => ({
          id: s.id,
          title: s.title,
          cue: [s.link_label, s.chart_label, s.description.split("\n")[0]]
            .filter(Boolean)
            .join(" · ")
            .slice(0, 120),
          pages: s.pages.length,
          audio: !!s.listening_url,
          likes: s.likes,
          editable: manager || user?.id === s.owner,
        }))}
      />
    </main>
  );
}
