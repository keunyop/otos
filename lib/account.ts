import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { auth, emailReady, limitAuth, member } from "./auth";
import {
  minPasswordLength,
  maxPasswordLength,
  passwordHint,
  setupMinutes,
  usernameHint,
  usernamePattern,
} from "./credentials";
import { field, need, Problem, rows, transaction } from "./db";

function forwarded(result: Response, fallback: string, data: object = {}) {
  if (!result.ok)
    throw new Problem(
      result.status,
      result.status >= 500 ? "Please try again in a few minutes." : fallback,
    );
  const out = Response.json({ ok: true, ...data });
  for (const cookie of result.headers.getSetCookie())
    out.headers.append("Set-Cookie", cookie);
  return out;
}

const validUsername = new RegExp(`^${usernamePattern}$`);
const retry =
  "This code is incorrect or expired. Try the newest code or request another.";
function code(value: unknown) {
  const otp = field(value, 6);
  need(/^\d{6}$/.test(otp), 400, "Enter the six-digit code.");
  return otp;
}
function newPassword(value: unknown) {
  need(
    typeof value === "string" &&
      value.length >= minPasswordLength &&
      value.length <= maxPasswordLength &&
      value.trim().length > 0,
    400,
    passwordHint,
  );
  return value;
}

async function setupUsername(b: Record<string, unknown>, req: Request) {
  const session = await auth().api.getSession({ headers: req.headers });
  need(session, 401, "Sign in to continue.");
  const { user } = session;
  need(user.emailVerified, 403, "Verify your email first.");
  need(!user.username, 409, "You already have a username.");
  need(
    field(b.email, 254).toLowerCase() === user.email,
    403,
    "Sign in again with the same email.",
  );
  const username = field(b.username, 28).toLowerCase();
  need(validUsername.test(username), 400, usernameHint);
  const password = newPassword(b.password);
  await limitAuth(req, "username/" + user.id);
  const unavailable = "That username is taken. Try another one.";
  // Keep names from previously linked accounts available to their owners.
  const reserved = await rows(
    'select 1 from otos."user" where lower(name)=$1 and id<>$2 and username is null',
    [username, user.id],
  );
  need(!reserved.length, 409, unavailable);
  const hash = await (await auth().$context).password.hash(password);
  // Claim the username and credential together. A duplicate or expired
  // session must leave the original account and password untouched.
  try {
    await transaction(async (db) => {
      const updated = await db.query(
        `update otos."user" u set username=$1,"updatedAt"=now()
         where u.id=$2 and u.username is null and u."emailVerified" and u.email=$3
           and exists(select 1 from otos.session s where s.id=$4 and s."userId"=u.id
             and s."expiresAt">now() and s."createdAt">now()-make_interval(mins=>$5))`,
        [username, user.id, user.email, session.session.id, setupMinutes],
      );
      need(
        updated.rowCount,
        403,
        "Verify your email again in Account settings to set up a username.",
      );
      // Previously linked accounts can have an inactive password. Replace it
      // only when enabling username sign-in for the first time.
      const credential = await db.query(
        `insert into otos.account(id,"accountId","userId","providerId",password,"createdAt","updatedAt")
         values(gen_random_uuid(),$1,$1,'credential',$2,now(),now())
         on conflict ("providerId","accountId") do update set password=$2,"updatedAt"=now()
         where otos.account."userId"=$1`,
        [user.id, hash],
      );
      need(
        credential.rowCount,
        409,
        "Couldn’t save the password. Sign in again.",
      );
    });
  } catch (error) {
    if ((error as { code?: string }).code === "23505")
      throw new Problem(409, unavailable);
    throw error;
  }
  return Response.json({ ok: true });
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
    const name = field(b.username, 28).toLowerCase();
    need(
      validUsername.test(name) && typeof b.password === "string" && b.password,
      400,
      "Enter your existing username and password.",
    );
    await limitAuth(req, name);
    const [account] = await rows<{ email: string }>(
      'select email from otos."user" where username=$1',
      [name],
    );
    return forwarded(
      await api.signInEmail({
        headers,
        asResponse: true,
        body: {
          // Better Auth does the same password work for an unknown username.
          email: account?.email ?? randomUUID() + "@disabled.invalid",
          password: b.password,
          rememberMe: true,
        },
      }),
      "Check your username and password or sign in by email.",
    );
  }
  if (action === "setup-username") return setupUsername(b, req);
  if (action === "send-reset-code" || action === "reset-password") {
    const current = await member();
    need(
      current?.email && current.username,
      403,
      "Sign in and connect your email first.",
    );
    const email = current.email;
    const sending = action === "send-reset-code";
    await limitAuth(
      req,
      (sending ? "send/" : "check/") + email,
      sending ? 4 : 12,
    );
    if (sending) {
      need(emailReady(), 503, "Email is unavailable. Try again later.");
      return forwarded(
        await api.requestPasswordResetEmailOTP({
          headers,
          body: { email },
          asResponse: true,
        }),
        "Couldn’t send the code. Try again later.",
      );
    }
    return forwarded(
      await api.resetPasswordEmailOTP({
        headers,
        body: { email, otp: code(b.otp), password: newPassword(b.password) },
        asResponse: true,
      }),
      retry,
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
      emailReady(),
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
  const otp = code(b.otp);
  if (linking) {
    const result = await api.changeEmailEmailOTP({
      headers,
      body: { newEmail: email, otp },
      asResponse: true,
    });
    if (result.ok) await api.revokeOtherSessions({ headers });
    return forwarded(result, retry);
  }
  // Sign-in must not accidentally register a mistyped address. Better Auth
  // only reports a missing user after validating the code for this address.
  if (b.intent === "sign-in") {
    const check = await api.checkVerificationOTP({
      headers,
      asResponse: true,
      body: { email, otp, type: "sign-in" },
    });
    if (!check.ok) {
      if ((await check.json()).code === "USER_NOT_FOUND")
        return Response.json({ needsAccount: true });
      return forwarded(check, retry);
    }
  }
  const displayName = field(b.displayName ?? "", 80, false) || "Member";
  const name = randomUUID();
  const result = await api.signInEmailOTP({
    headers,
    asResponse: true,
    body: { email, otp, name, displayName },
  });
  if (!result.ok) return forwarded(result, retry);
  const { user } = await result.json();
  return forwarded(result, retry, {
    created: user.name === name,
    hasUsername: !!user.username,
  });
}
