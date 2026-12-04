import { notFound } from "next/navigation";
import { getSet } from "@/lib/read";
import { Editor } from "@/components/editor";
export default async function Add({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const list = await getSet((await params).id);
  if (!list) notFound();
  return <Editor list={list} />;
}
