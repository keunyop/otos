import { audioUrl } from "@/lib/cloud-audio";
import { member } from "@/lib/auth";
import { Problem } from "@/lib/db";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await member();
  if (!user) return new Response("Sign in to listen.", { status: 401 });
  try {
    return new Response(null, {
      status: 307,
      headers: {
        Location: await audioUrl((await params).id, user.id),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return new Response("Recording unavailable.", {
      status: e instanceof Problem ? e.status : 503,
    });
  }
}
