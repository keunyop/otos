import "server-only";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import {
  S3Client,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { fromWebToken } from "@aws-sdk/credential-providers";
import { getVercelOidcToken } from "@vercel/oidc";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { pool, rows, need, uuid, Problem } from "./db";
import { requireSet } from "./teams";
import { imageTypes, imageHelp, MAX_BYTES } from "./types";
export const Bucket = "otos-images-278912422914-us-west-2-an";
export const s3 = new S3Client({
  region: "us-west-2",
  credentials: process.env.OTOS_AWS_ROLE_ARN
    ? async () =>
        fromWebToken({
          roleArn: process.env.OTOS_AWS_ROLE_ARN!,
          webIdentityToken: await getVercelOidcToken(),
          roleSessionName: "otos-production",
        })()
    : process.env.OTOS_AWS_ACCESS_KEY_ID
      ? {
          accessKeyId: process.env.OTOS_AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.OTOS_AWS_SECRET_ACCESS_KEY!,
        }
      : undefined,
});
type Upload = {
  id: string;
  object_key: string;
  size: number;
  mime: string;
  verified: boolean;
  checksum: string;
};
export async function prepare(
  owner: string,
  set: string | null,
  mime: unknown,
  size: unknown,
  checksum: unknown,
  library: string | null = null,
) {
  need(
    typeof mime === "string" &&
      imageTypes.includes(mime) &&
      typeof size === "number" &&
      Number.isInteger(size) &&
      size > 0 &&
      size <= MAX_BYTES,
    400,
    imageHelp,
  );
  need(
    typeof checksum === "string" && /^[A-Za-z0-9+/]{43}=$/.test(checksum),
    400,
    "Please select the photo again.",
  );
  if (set) await requireSet(set, owner);
  else
    need(
      (
        await rows(
          "select id from otos.visible_library_songs($2) where id=$1",
          [uuid(library), owner],
        )
      ).length,
      404,
      "This library song is unavailable.",
    );
  const id = randomUUID(),
    Key = "otos/sheets/" + id;
  const grant = await createPresignedPost(s3, {
    Bucket,
    Key,
    Expires: 240,
    Fields: {
      "Content-Type": mime,
      "x-amz-checksum-algorithm": "SHA256",
      "x-amz-checksum-sha256": checksum,
    },
    Conditions: [["content-length-range", size, size]],
  });
  await pool.query(
    "insert into otos.uploads(id,setlist,owner,object_key,mime,size,checksum,library_draft) values($1,$2,$3,$4,$5,$6,$7,$8)",
    [id, set, owner, Key, mime, size, checksum, library],
  );
  return { id, ...grant };
}
export async function verify(owner: string, id: string) {
  const [u] = await rows<Upload>(
    `select * from otos.uploads u where id=$1 and owner=$2 and
     (exists(select 1 from otos.visible_library_songs($2) where id=u.library_draft)
      or exists(select 1 from otos.member_sets where id=u.setlist and member=$2))`,
    [uuid(id), owner],
  );
  need(u, 404, "This upload has expired. Choose the photo again.");
  if (u.verified) return;
  const file = await s3.send(
    new GetObjectCommand({
      Bucket,
      Key: u.object_key,
      ChecksumMode: "ENABLED",
    }),
  );
  need(
    file.ContentLength === u.size && file.ContentType === u.mime && file.Body,
    400,
    imageHelp,
  );
  const buffer = Buffer.from(await file.Body.transformToByteArray());
  need(
    createHash("sha256").update(buffer).digest("base64") === u.checksum,
    400,
    "The photo was interrupted. Upload it again.",
  );
  try {
    const src = sharp(buffer, {
      limitInputPixels: 70000000,
      failOn: "warning",
    });
    const meta = await src.metadata();
    need(
      "image/" + meta.format === u.mime &&
        meta.width &&
        meta.height &&
        (meta.pages ?? 1) === 1,
      400,
      imageHelp,
    );
    await src.resize({ width: 32, height: 32, fit: "inside" }).toBuffer();
    await pool.query(
      "update otos.uploads set verified=true,width=$2,height=$3 where id=$1",
      [id, meta.width, meta.height],
    );
  } catch {
    throw new Problem(
      400,
      "This photo could not be read. Choose a complete JPEG, PNG or WebP image.",
    );
  }
}
export async function readPage(id: string, user?: string) {
  const [u] = await rows<Upload>(
    `select u.object_key,u.mime from otos.uploads u join otos.pages p on p.id=u.id
     join otos.member_sets ms on ms.id=u.setlist and ms.member=$2
     where u.id=$1 and u.verified
     union all select p.object_key,p.mime from otos.library_pages p
     join otos.visible_library_songs($2) s on s.id=p.library_id
     where p.id=$1 limit 1`,
    [uuid(id), user ?? null],
  );
  need(u, 404, "This page is unavailable.");
  return getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket,
      Key: u.object_key,
      ResponseContentType: u.mime,
    }),
    { expiresIn: 300 },
  );
}
export async function copyPage(owner: string, set: string, source: string) {
  const result = await rows<{ id: string }>(
    `insert into otos.uploads(setlist,owner,object_key,mime,size,checksum,width,height,verified)
     select ms.id,ms.member,p.object_key,p.mime,p.size,p.checksum,p.width,p.height,true
     from otos.library_pages p join otos.library_songs s on s.id=p.library_id
     join otos.member_sets ms on ms.id=$2 and ms.member=$3
     where p.id=$1 and (s.team_id is null or s.team_id=ms.team_id) returning id`,
    [uuid(source), set, owner],
  );
  need(
    result.length,
    404,
    "The selected sheet is unavailable. Search for the song again.",
  );
  return result[0];
}
export async function cleanStorage() {
  await pool.query(
    "delete from otos.recordings where not verified and created_at < now()-interval '1 day'",
  );

  await pool.query(
    `delete from otos.uploads u where u.created_at<now()-interval '1 day' and not exists(select 1 from otos.pages p where p.id=u.id)`,
  );
  const pending = await rows<{ object_key: string }>(
    "select object_key from otos.object_cleanup where after_at<=now() order by after_at limit 32",
  );
  await Promise.all(
    pending.map(async ({ object_key: Key }) => {
      await s3.send(new DeleteObjectCommand({ Bucket, Key }));
      await pool.query("delete from otos.object_cleanup where object_key=$1", [
        Key,
      ]);
    }),
  );
}
