import "server-only";
import { betterAuth } from "better-auth";
import { Kysely, PostgresDialect } from "kysely";
import { headers } from "next/headers";
import { cache } from "react";
import { createHmac } from "node:crypto";
import { pool, rows, need } from "./db";

export const origin = () =>
  process.env.OTOS_ORIGIN ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL
    : "http://localhost:3000");
let singleton: ReturnType<typeof makeAuth> | undefined;
function makeAuth() {
  const db = new Kysely<Record<string, never>>({
    dialect: new PostgresDialect({ pool }),
  }).withSchema("otos");
  return betterAuth({
    appName: "okos",
    baseURL: origin(),
    secret: process.env.BETTER_AUTH_SECRET,
    database: { db, type: "postgres" },
    user: {
      additionalFields: { displayName: { type: "string", required: false } },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 1,
      maxPasswordLength: Number.POSITIVE_INFINITY,
    },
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
      }
    : null;
});
export async function limitAuth(req: Request, name: string) {
  const ip =
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0] || "local";
  for (const [key, max] of [
    ["ip/" + ip, 45],
    ["name/" + name, 12],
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
