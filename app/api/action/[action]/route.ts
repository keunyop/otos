import { audioAction } from "@/lib/cloud-audio";
import { after } from "next/server";
import { auth, limitAuth, member, origin } from "@/lib/auth";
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
    if (action !== "sign-in" && action !== "sign-up")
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
    const displayName = () => {
      const name =
        typeof b.displayName === "string" ? b.displayName.trim() : "";
      need(
        name.length > 0 && name.length <= 80,
        400,
        "Enter a name of up to 80 characters.",
      );
      return name;
    };
    if (action === "sign-in" || action === "sign-up" || action === "sign-out") {
      let result: Response;
      if (action === "sign-out")
        result = await auth().api.signOut({
          headers: req.headers,
          asResponse: true,
        });
      else {
        const name = typeof b.username === "string" ? b.username.trim() : "";
        need(
          /^[a-zA-Z0-9_]{3,28}$/.test(name),
          400,
          "Use 3–28 letters, numbers or underscores for your username.",
        );
        need(
          typeof b.password === "string" && b.password !== "",
          400,
          "Enter a password.",
        );
        const email = name.toLowerCase() + "@members.otos.invalid";
        await limitAuth(req, name.toLowerCase());
        result =
          action === "sign-up"
            ? await auth().api.signUpEmail({
                headers: req.headers,
                body: {
                  name,
                  displayName: displayName(),
                  email,
                  password: b.password,
                },
                asResponse: true,
              })
            : await auth().api.signInEmail({
                headers: req.headers,
                body: { email, password: b.password, rememberMe: true },
                asResponse: true,
              });
      }
      if (!result.ok)
        throw new Problem(
          result.status,
          action === "sign-up"
            ? "That username may already be taken. Try another."
            : "The username or password is incorrect.",
        );
      const out = Response.json({ ok: true });
      for (const cookie of result.headers.getSetCookie())
        out.headers.append("Set-Cookie", cookie);
      return out;
    }
    const current = await member();
    need(current, 401, "Sign in to continue.");
    if (action === "update-name") {
      await auth().api.updateUser({
        headers: req.headers,
        body: { displayName: displayName() },
      });
      return Response.json({ ok: true });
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
