import { member } from "@/lib/auth";
import { getLibrarySong, searchSongs } from "@/lib/library";
import { getSet } from "@/lib/read";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const id = params.get("id");
  const user = await member();
  if (id) {
    const song = await getLibrarySong(id, user?.id);
    return Response.json(song ?? null, { status: song ? 200 : 404, headers });
  }
  const q = params.get("q")?.trim().slice(0, 160) ?? "";
  if (!q) return Response.json([], { headers });
  const set = params.get("set");
  if (set) {
    const list = await getSet(set);
    if (!user || !list) return Response.json([], { status: 404, headers });
    return Response.json(
      await searchSongs(q, 0, 12, {
        user: user.id,
        team: list.team_id,
        includePublic: true,
      }),
      { headers },
    );
  }
  return Response.json(await searchSongs(q, 0, 12), { headers });
}
