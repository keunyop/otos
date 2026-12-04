import { notFound } from "next/navigation";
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
  const user = await member(),
    song = (await getSongs(id)).find((s) => s.id === key);
  if (!song || !user || (song.owner !== user.id && list.owner !== user.id))
    notFound();
  return <Editor list={list} song={song} />;
}
