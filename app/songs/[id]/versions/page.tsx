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
  if (!(await member())) return <PrivateSet home />;
  const song = await getLibrarySong((await params).id);
  if (!song) notFound();
  return <Editor library={song} />;
}
