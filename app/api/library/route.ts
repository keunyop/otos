import { searchSongs } from "@/lib/library";
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q")?.trim().slice(0, 160) ?? "";
  return Response.json(q ? await searchSongs(q, 0, 12) : []);
}
