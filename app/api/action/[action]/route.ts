import { audioAction } from "@/lib/cloud-audio";
import { after } from "next/server";
import { cookies } from "next/headers";
import { teamAction } from "@/lib/teams";
import { accountAction } from "@/lib/account";
import { limitAuth, member, origin } from "@/lib/auth";
import { mutate } from "@/lib/actions";
import { cleanStorage } from "@/lib/storage";
import { need, Problem } from "@/lib/db";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ action: string }> },
) {
  try {
    const { action } = await params;
    need(
      req.headers.get("origin") === new URL(req.url).origin ||
        req.headers.get("origin") === origin(),
      403,
      "Open okos and try again.",
    );
    need(
      req.headers.get("content-type")?.startsWith("application/json"),
      415,
      "Please send a JSON request.",
    );
    const raw = await req.text();
    need(raw.length < 24000, 413, "This request is too large.");
    let b;
    try {
      b = JSON.parse(raw);
    } catch {
      throw new Problem(400, "Please check the request.");
    }
    need(
      b && typeof b === "object" && !Array.isArray(b),
      400,
      "Please check the request.",
    );
    if (
      [
        "sign-in",
        "sign-out",
        "send-code",
        "check-code",
        "setup-username",
        "send-reset-code",
        "reset-password",
        "send-link-code",
        "link-email",
        "revoke-sessions",
        "update-name",
      ].includes(action)
    )
      return await accountAction(action, b, req);
    const current = await member();
    need(current, 401, "Sign in to continue.");
    if (action.endsWith("-team")) {
      if (action === "join-team" || action === "create-team")
        await limitAuth(req, action + "/" + current.id);
      const result = await teamAction(action, b, current.id);
      if ("id" in result && result.id)
        (await cookies()).set("okos-team", result.id, {
          path: "/",
          sameSite: "lax",
          httpOnly: true,
          secure: origin().startsWith("https:"),
          maxAge: 60 * 60 * 24 * 90,
        });
      return Response.json(result, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    const data = ["prepare-audio", "verify-audio", "delete-audio"].includes(
      action,
    )
      ? await audioAction(action, b, current.id)
      : await mutate(action, b, current.id);
    if (
      [
        "delete-setlist",
        "delete-song",
        "edit-song",
        "add-song",
        "prepare-photo",
        "prepare-version-photo",
        "add-version",
        "delete-audio",
        "prepare-audio",
      ].includes(action)
    )
      after(() =>
        cleanStorage().catch(() =>
          console.error("Sheet cleanup will retry on the next change."),
        ),
      );
    return Response.json(data);
  } catch (e) {
    if (e instanceof Problem)
      return Response.json({ error: e.message }, { status: e.status });
    console.error(
      "okos request failed",
      e instanceof Error ? e.name : "UnknownError",
      (e as { code?: string })?.code ?? "",
    );
    return Response.json(
      { error: "That change could not be saved. Please try again." },
      { status: 503 },
    );
  }
}
