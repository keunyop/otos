import { notFound } from "next/navigation";
import { member } from "@/lib/auth";
import { getLibrarySong } from "@/lib/library";
import { Editor } from "@/components/editor";
import { PrivateSet } from "@/components/session";

export default async function AddVersion({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await member();
  if (!user) return <PrivateSet home />;
  const song = await getLibrarySong((await params).id, user.id);
  if (!song) notFound();
  return <Editor library={song} />;
}
