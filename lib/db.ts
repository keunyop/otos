import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
const shared = globalThis as typeof globalThis & { otosPool?: Pool };
export const pool = (shared.otosPool ??= new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes("pooler.supabase.com")
    ? {
        rejectUnauthorized: true,
        ca: readFileSync(join(process.cwd(), "db/supabase-ca.crt"), "utf8"),
      }
    : undefined,
  max: 4,
  idleTimeoutMillis: 15000,
  connectionTimeoutMillis: 8000,
}));
export async function rows<T extends QueryResultRow>(
  sql: string,
  values: unknown[] = [],
) {
  return (await pool.query<T>(sql, values)).rows;
}
export async function transaction<T>(fn: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function need(
  condition: unknown,
  status: number,
  message: string,
): asserts condition {
  if (!condition) throw new Problem(status, message);
}
export function uuid(value: unknown): string {
  need(
    typeof value === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        value,
      ),
    400,
    "This link is invalid.",
  );
  return value;
}
export function field(value: unknown, max: number, required = true) {
  need(
    typeof value === "string" &&
      value.trim().length <= max &&
      (!required || value.trim().length > 0),
    400,
    "Please check the text and try again.",
  );
  return value.trim();
}
