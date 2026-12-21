import "server-only";
import { GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { Bucket, s3 } from "./storage";
import { need, rows, uuid } from "./db";
import { maxTakeBytes } from "./practice";
type AudioRow = {
  id: string;
  object_key: string;
  verified: boolean;
  mime: string;
  size: number;
  checksum: string;
};
export async function audioAction(
  action: string,
  body: Record<string, unknown>,
  owner: string,
) {
  const id = uuid(body.id),
    song = uuid(body.song);
  need(
    (
      await rows(
        `select 1 from otos.songs s join otos.member_sets m on s.setlist=m.id
     where s.id=$1 and m.member=$2`,
        [song, owner],
      )
    ).length,
    404,
    "Recording unavailable.",
  );
  if (action === "prepare-audio") {
    const mime = body.mime,
      size = body.size,
      checksum = body.checksum;
    need(
      typeof mime === "string" &&
        ["audio/webm", "audio/mp4", "audio/ogg"].includes(mime) &&
        typeof size === "number" &&
        Number.isInteger(size) &&
        size > 0 &&
        size <= 256 * 1024 * 1024,
      400,
      "Choose a recording under 256 MB in WebM, MP4 or Ogg format.",
    );
    need(
      typeof checksum === "string" && /^[A-Za-z0-9+/]{43}=$/.test(checksum),
      400,
      "Invalid recording checksum.",
    );
    const key = "otos/sheets/recordings/" + id;
    await rows(
      `insert into otos.recordings(id,song,owner,object_key,mime,size,checksum) select $1,id,$3,$4,$5,$6,$7 from otos.songs where id=$2 on conflict(id) do nothing`,
      [id, song, owner, key, mime, size, checksum],
    );
    const [r] = await rows<AudioRow>(
      "select * from otos.recordings where id=$1 and owner=$2 and song=$3",
      [id, owner, song],
    );
    need(
      r && r.checksum === checksum && r.size === size && r.mime === mime,
      409,
      "Could not reserve this recording.",
    );
    if (r.verified) return { ready: true };
    return createPresignedPost(s3, {
      Bucket,
      Key: key,
      Expires: 240,
      Fields: {
        "Content-Type": mime,
        "x-amz-checksum-algorithm": "SHA256",
        "x-amz-checksum-sha256": checksum,
      },
      Conditions: [["content-length-range", size, size]],
    });
  }
  const [r] = await rows<AudioRow>(
    "select * from otos.recordings where id=$1 and owner=$2 and song=$3",
    [id, owner, song],
  );
  need(r, 404, "Recording unavailable.");
  if (action === "delete-audio") {
    await rows("delete from otos.recordings where id=$1 and owner=$2", [
      id,
      owner,
    ]);
    return {};
  }
  const head = await s3.send(
    new HeadObjectCommand({
      Bucket,
      Key: r.object_key,
      ChecksumMode: "ENABLED",
    }),
  );
  need(
    head.ContentLength === r.size &&
      head.ChecksumSHA256 === r.checksum &&
      head.ContentType === r.mime,
    400,
    "Recording upload was incomplete. Try again.",
  );
  const sample = await s3.send(
    new GetObjectCommand({ Bucket, Key: r.object_key, Range: "bytes=0-15" }),
  );
  const bytes = Buffer.from(await sample.Body!.transformToByteArray());
  need(
    r.mime === "audio/webm"
      ? bytes.subarray(0, 4).toString("hex") === "1a45dfa3"
      : r.mime === "audio/ogg"
        ? bytes.toString("ascii", 0, 4) === "OggS"
        : bytes.toString("ascii", 4, 8) === "ftyp",
    400,
    "This audio format could not be verified.",
  );
  await rows(
    "update otos.recordings set verified=true where id=$1 and owner=$2",
    [id, owner],
  );
  return {};
}
async function verifiedAudio(id: string, member: string) {
  const [r] = await rows<AudioRow>(
    `select r.* from otos.recordings r join otos.songs s on s.id=r.song
     join otos.member_sets m on m.id=s.setlist where r.id=$1 and r.verified and m.member=$2`,
    [uuid(id), member],
  );
  need(r, 404, "Recording unavailable.");
  return r;
}

// Browser decoding needs same-origin bytes. Keep normal playback on signed URLs.
export async function reviewAudio(
  id: string,
  member: string,
  signal: AbortSignal,
) {
  const r = await verifiedAudio(id, member);
  need(
    r.size <= maxTakeBytes,
    413,
    "This take is over 20 MB. Record a shorter passage to review it here.",
  );
  const object = await s3.send(
    new GetObjectCommand({ Bucket, Key: r.object_key }),
    { abortSignal: signal },
  );
  need(
    object.Body && object.ContentLength === r.size,
    502,
    "Recording unavailable.",
  );
  return new Response(object.Body.transformToWebStream(), {
    headers: {
      "Content-Type": r.mime,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export async function audioUrl(id: string, member: string) {
  const r = await verifiedAudio(id, member);
  return getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket,
      Key: r.object_key,
      ResponseContentType: r.mime,
    }),
    { expiresIn: 900 },
  );
}
