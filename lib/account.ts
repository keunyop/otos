import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { auth, limitAuth, member } from "./auth";
import { field, need, Problem } from "./db";

function forwarded(result: Response, fallback: string) {
  if (!result.ok)
    throw new Problem(
      result.status,
      result.status >= 500 ? "Please try again in a few minutes." : fallback,
    );
  const out = Response.json({ ok: true });
  for (const cookie of result.headers.getSetCookie())
    out.headers.append("Set-Cookie", cookie);
  return out;
}

export async function accountAction(
  action: string,
  b: Record<string, unknown>,
  req: Request,
) {
  const api = auth().api;
  const headers = req.headers;
  if (action === "sign-out")
    return forwarded(
      await api.signOut({ headers, asResponse: true }),
      "Try signing out again.",
    );
  if (action === "sign-in") {
    // Only existing synthetic credentials are accepted on this path.
    const name = field(b.username, 28).toLowerCase();
    need(
      /^[a-z0-9_]{3,28}$/.test(name) &&
        typeof b.password === "string" &&
        b.password,
      400,
      "Enter your existing username and password.",
    );
    await limitAuth(req, name);
    return forwarded(
      await api.signInEmail({
        headers,
        asResponse: true,
        body: {
          email: name + "@members.otos.invalid",
          password: b.password,
          rememberMe: true,
        },
      }),
      "Check your username and password or sign in by email.",
    );
  }
  if (action === "revoke-sessions" || action === "update-name") {
    need(await member(), 401, "Sign in to continue.");
    return forwarded(
      action === "revoke-sessions"
        ? await api.revokeOtherSessions({ headers, asResponse: true })
        : await api.updateUser({
            headers,
            body: { displayName: field(b.displayName, 80) },
            asResponse: true,
          }),
      "Sign in again to update your account.",
    );
  }

  const email = field(b.email, 254).toLowerCase();
  need(
    z.email().safeParse(email).success && !email.endsWith(".invalid"),
    400,
    "Enter a valid email address.",
  );
  const linking = action === "link-email" || action === "send-link-code";
  const sending = action === "send-code" || action === "send-link-code";
  await limitAuth(
    req,
    (sending ? "send/" : "check/") + email,
    sending ? 4 : 12,
  );
  if (linking) {
    const current = await member();
    need(
      current && !current.email,
      403,
      "Sign in with your existing username first.",
    );
    if (sending) {
      await limitAuth(req, "link/" + current.id);
      need(
        typeof b.password === "string" && b.password,
        400,
        "Confirm your password.",
      );
      const checked = await api.verifyPassword({
        headers,
        body: { password: b.password },
        asResponse: true,
      });
      need(checked.ok, 403, "Check your password and try again.");
    }
  }
  if (sending) {
    need(
      process.env.OTOS_SMTP_HOST && process.env.OTOS_SMTP_FROM,
      503,
      "Email sign-in is unavailable. Contact your team owner or use your existing username.",
    );
    const result = linking
      ? await api.requestEmailChangeEmailOTP({
          headers,
          body: { newEmail: email },
          asResponse: true,
        })
      : await api.sendVerificationOTP({
          headers,
          body: { email, type: "sign-in" },
          asResponse: true,
        });
    return forwarded(
      result,
      "Couldn’t send the code. Check your email address and try again.",
    );
  }
  const otp = field(b.otp, 6);
  need(/^\d{6}$/.test(otp), 400, "Enter the six-digit code.");
  const retry =
    "This code is incorrect or expired. Try the newest code or request another.";
  if (linking) {
    const result = await api.changeEmailEmailOTP({
      headers,
      body: { newEmail: email, otp },
      asResponse: true,
    });
    if (result.ok) await api.revokeOtherSessions({ headers });
    return forwarded(result, retry);
  }
  const displayName = field(b.displayName ?? "", 80, false) || "Member";
  return forwarded(
    await api.signInEmailOTP({
      headers,
      asResponse: true,
      body: { email, otp, name: randomUUID(), displayName },
    }),
    retry,
  );
}
