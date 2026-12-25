import "server-only";
import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins/email-otp";
import { createTransport } from "nodemailer";
import { Kysely, PostgresDialect } from "kysely";
import { headers } from "next/headers";
import { cache } from "react";
import { createHmac } from "node:crypto";
import { pool, rows, need } from "./db";
import {
  minPasswordLength,
  maxPasswordLength,
  setupMinutes,
} from "./credentials";
import { codeMinutes, verificationEmail } from "./verification-email";

export const origin = () =>
  process.env.OTOS_ORIGIN ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL
    : "http://localhost:3000");
const sender = () => process.env.OTOS_SMTP_FROM || process.env.OTOS_SMTP_USER;
export function emailReady() {
  return Boolean(
    process.env.OTOS_SMTP_HOST &&
      sender() &&
      (process.env.OTOS_SMTP_HOST === "127.0.0.1" ||
        (process.env.OTOS_SMTP_USER && process.env.OTOS_SMTP_PASSWORD)),
  );
}
let singleton: ReturnType<typeof makeAuth> | undefined;
function makeAuth() {
  const db = new Kysely<Record<string, never>>({
    dialect: new PostgresDialect({ pool }),
  }).withSchema("otos");
  return betterAuth({
    appName: "okos",
    baseURL: origin(),
    trustedOrigins:
      process.env.VERCEL_ENV === "production"
        ? ["https://okos-khaki.vercel.app", "https://otos-khaki.vercel.app"]
        : [],
    secret: process.env.BETTER_AUTH_SECRET,
    database: { db, type: "postgres" },
    user: {
      additionalFields: {
        displayName: { type: "string", required: false },
        username: { type: "string", required: false, input: false },
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength,
      maxPasswordLength,
      revokeSessionsOnPasswordReset: true,
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: codeMinutes * 60,
        allowedAttempts: 3,
        storeOTP: {
          hash: async (code) =>
            createHmac("sha256", process.env.BETTER_AUTH_SECRET!)
              .update("otp/" + code)
              .digest("hex"),
        },
        changeEmail: { enabled: true },
        async sendVerificationOTP({ email, otp, type }) {
          const host = process.env.OTOS_SMTP_HOST!;
          const port = Number(process.env.OTOS_SMTP_PORT || 587);
          const mail = createTransport({
            host,
            port,
            secure: port === 465,
            requireTLS: host !== "127.0.0.1" && port !== 465,
            auth: process.env.OTOS_SMTP_USER
              ? {
                  user: process.env.OTOS_SMTP_USER,
                  pass:
                    host === "smtp.gmail.com"
                      ? process.env.OTOS_SMTP_PASSWORD?.replace(/\s/g, "")
                      : process.env.OTOS_SMTP_PASSWORD,
                }
              : undefined,
            connectionTimeout: 10000,
            socketTimeout: 15000,
          });
          await mail.sendMail({
            from: sender(),
            to: email,
            ...verificationEmail(otp, type),
          });
        },
      }),
    ],
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 86400,
      cookieCache: { enabled: false },
    },
    advanced: {
      cookiePrefix: "otos",
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
    },
    telemetry: { enabled: false },
    logger: { disabled: true },
  });
}
export const auth = () => (singleton ??= makeAuth());
export const member = cache(async () => {
  const h = await headers();
  if (!h.get("cookie")?.includes("otos.session_token")) return null;
  const session = await auth().api.getSession({ headers: h });
  return session
    ? {
        id: session.user.id,
        name: session.user.displayName || session.user.name,
        email: session.user.emailVerified ? session.user.email : null,
        username: session.user.username ?? null,
        setupUntil: session.session.createdAt.getTime() + setupMinutes * 60_000,
      }
    : null;
});
export async function limitAuth(req: Request, name: string, maxAttempts = 12) {
  const ip =
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0] || "local";
  for (const [key, max] of [
    ["ip/" + ip, 45],
    ["name/" + name, maxAttempts],
  ] as const) {
    const digest = createHmac("sha256", process.env.BETTER_AUTH_SECRET!)
      .update(key)
      .digest("hex");
    const [r] = await rows<{ hits: number }>(
      `insert into otos.attempts as a(key,hits,until_at) values($1,1,now()+interval '10 minutes')
    on conflict(key) do update set hits=case when a.until_at<=now() then 1 else a.hits+1 end,
    until_at=case when a.until_at<=now() then excluded.until_at else a.until_at end returning hits`,
      [digest],
    );
    need(r.hits <= max, 429, "Too many attempts. Try again in ten minutes.");
  }
  await pool.query("delete from otos.attempts where until_at < now()");
}
