import { readPage } from "@/lib/storage";
import { member } from "@/lib/auth";
import { Problem } from "@/lib/db";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    return new Response(null, {
      status: 307,
      headers: {
        Location: await readPage((await params).id, (await member())?.id),
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (e) {
    return new Response(
      e instanceof Problem
        ? e.message
        : "Sheet music is temporarily unavailable.",
      { status: e instanceof Problem ? e.status : 503 },
    );
  }
}
