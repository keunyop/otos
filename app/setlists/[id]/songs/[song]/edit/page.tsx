import { notFound } from "next/navigation";
import { getLibrarySong } from "@/lib/library";
import { getSet, getSongs } from "@/lib/read";
import { member } from "@/lib/auth";
import { Editor } from "@/components/editor";
export default async function Edit({
  params,
}: {
  params: Promise<{ id: string; song: string }>;
}) {
  const { id, song: key } = await params,
    list = await getSet(id);
  if (!list) notFound();
  const user = await member();
  if (!user) notFound();
  const song = (await getSongs(id, user.id)).find((s) => s.id === key);
  if (
    !song ||
    (list.team_owner !== user.id &&
      song.owner !== user.id &&
      list.owner !== user.id)
  )
    notFound();
  return (
    <Editor
      list={list}
      song={song}
      catalog={await getLibrarySong(song.library_id, user.id)}
    />
  );
}
