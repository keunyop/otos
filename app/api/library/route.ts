import { getLibrarySong, searchSongs } from "@/lib/library";
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const id = params.get("id");
  if (id) {
    const song = await getLibrarySong(id);
    return Response.json(song ?? null, { status: song ? 200 : 404 });
  }
  const q = params.get("q")?.trim().slice(0, 160) ?? "";
  return Response.json(q ? await searchSongs(q, 0, 12) : []);
}
