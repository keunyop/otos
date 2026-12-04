import { notFound } from "next/navigation";
import Link from "next/link";
import {
  CalendarDays,
  ChevronLeft,
  ArrowUpRight,
  Music2,
  Files,
  Heart,
} from "lucide-react";
import type { Metadata } from "next";
import { getSet, getSongs } from "@/lib/read";
import { longDate } from "@/lib/types";
import { member, origin } from "@/lib/auth";
import {
  AddSong,
  SetForm,
  DeleteButton,
  Share,
  Move,
} from "@/components/set-actions";
type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const list = await getSet((await params).id);
  if (!list) return { title: "Setlist unavailable" };
  const title = list.title + " · " + longDate(list.date),
    url = origin() + "/setlists/" + list.id;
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
          url: origin() + "/share-image",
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
  if (!list) notFound();
  const user = await member(),
    songs = await getSongs(list.id, user?.id),
    manager = user?.id === list.owner;
  return (
    <main>
      <Link href="/" className="back">
        <ChevronLeft />
        Setlists
      </Link>
      <div className="kicker">
        <CalendarDays size={16} />
        {longDate(list.date)}
      </div>
      <h1>{list.title}</h1>
      <div className="actions">
        <AddSong set={list.id} />
        <Share url={origin() + "/setlists/" + list.id} title={list.title} />
      </div>
      <section>
        <h2 className="sectionTitle">
          Song order <span className="count">{songs.length}</span>
        </h2>
        {!songs.length ? (
          <div className="archiveEmpty">
            <Music2 />
            <p>No songs yet. Add the first song for this service.</p>
          </div>
        ) : (
          <ol className="songs">
            {songs.map((s, i) => (
              <li key={s.id}>
                <div className="songRow">
                  <span className="track">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <Link
                    className="songLink"
                    href={"/setlists/" + list.id + "/songs/" + s.id}
                  >
                    <h3>{s.title}</h3>
                    <small>
                      <Files size={14} />
                      {s.pages.length} {s.pages.length === 1 ? "page" : "pages"}{" "}
                      <Heart size={14} />
                      {s.likes}
                    </small>
                    <span className="viewLink">
                      {s.pages.length ? "View sheet music" : "View song"}{" "}
                      <ArrowUpRight size={16} />
                    </span>
                  </Link>
                  {manager && (
                    <Move
                      set={list.id}
                      song={s.id}
                      index={i}
                      count={songs.length}
                    />
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
      {manager && (
        <details className="manage">
          <summary>Manage setlist</summary>
          <div className="actions">
            <SetForm list={list} />
            <DeleteButton
              what="setlist"
              data={{ set: list.id }}
              destination="/"
            />
          </div>
        </details>
      )}
    </main>
  );
}
