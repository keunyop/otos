import { member, origin } from "@/lib/auth";
import { need, Problem, transaction } from "@/lib/db";
import {
  analysisRequest,
  readFeedback,
  readDifferences,
} from "@/lib/practice-ai";
import { isPracticeAiEnabled } from "@/lib/practice-config";
import {
  focuses,
  maxClipSeconds,
  maxReviewBytes,
  minSeconds,
  sampleRate,
  type Focus,
} from "@/lib/practice";

export const maxDuration = 90;

async function reserveReview(memberId: string) {
  // Share the existing database-backed counters across serverless instances.
  await transaction(async (c) => {
    for (const [key, limit] of [
      ["practice/user/" + memberId, 6],
      ["practice/total", 30],
    ] as const) {
      const { rows } = await c.query(
        `insert into otos.attempts as a(key,hits,until_at) values($1,1,now()+interval '1 hour')
        on conflict(key) do update set hits=case when a.until_at<=now() then 1 else a.hits+1 end,
        until_at=case when a.until_at<=now() then excluded.until_at else a.until_at end returning hits`,
        [key],
      );
      need(
        rows[0].hits <= limit,
        429,
        "The hourly AI review limit was reached. Try again later.",
      );
    }
  });
}

async function audioBody(request: Request) {
  const reader = request.body?.getReader();
  need(reader, 400, "Choose a recording.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxReviewBytes) {
      await reader.cancel();
      throw new Problem(413, "Choose a shorter excerpt.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

function json(data: object, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(req: Request) {
  if (!isPracticeAiEnabled())
    return json({ error: "AI feedback is disabled." }, 404);
  try {
    const url = new URL(req.url);
    const from = req.headers.get("origin");
    need(
      from && (from === url.origin || from === origin()),
      403,
      "Open okos and try again.",
    );
    const current = await member();
    need(current, 401, "Sign in to request AI feedback.");
    const key = process.env.OPENAI_API_KEY?.trim();
    need(key, 503, "AI feedback is not connected yet.");
    const focus = url.searchParams.get("focus"),
      language = url.searchParams.get("language");
    need(
      focus &&
        Object.hasOwn(focuses, focus) &&
        (language === "English" || language === "Korean"),
      400,
      "Check your review options.",
    );
    const mime = req.headers.get("content-type")?.split(";")[0];
    need(
      mime &&
        ["audio/pcm", "audio/webm", "audio/ogg", "audio/mp4"].includes(mime),
      415,
      "Choose a supported recording.",
    );
    need(
      Number(req.headers.get("content-length")) <= maxReviewBytes,
      413,
      "Choose a shorter excerpt.",
    );
    const bytes = await audioBody(req);
    let duration = Number(url.searchParams.get("duration"));
    if (mime === "audio/pcm") {
      duration = bytes.length / (sampleRate * 2);
      need(
        bytes.length % 2 === 0 &&
          duration >= minSeconds &&
          duration <= maxClipSeconds,
        400,
        "Choose 5 to 120 seconds of music.",
      );
    } else {
      need(
        bytes.length >= 16 &&
          duration > maxClipSeconds &&
          duration <= 600 &&
          (mime === "audio/webm"
            ? bytes.readUInt32BE(0) === 0x1a45dfa3
            : mime === "audio/ogg"
              ? bytes.toString("ascii", 0, 4) === "OggS"
              : bytes.toString("ascii", 4, 8) === "ftyp"),
        400,
        "Choose a valid recording or a shorter excerpt.",
      );
    }
    const evidence = req.headers.get("X-Practice-Differences");
    const differences =
      evidence === null ? undefined : readDifferences(evidence, duration);
    need(
      differences !== null &&
        (!differences ||
          (mime === "audio/pcm" &&
            (focus === "band" ||
              (focus === "groove" &&
                differences.every(
                  (d) => d.withinTake && d.kind === "timing",
                ))))),
      400,
      "Check the reference and passage.",
    );
    await reserveReview(current.id);
    const upstream = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(
        analysisRequest(
          bytes,
          mime,
          duration,
          focus as Focus,
          language,
          differences,
        ),
      ),
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(75_000)]),
      cache: "no-store",
    });
    if (!upstream.ok) {
      if (upstream.status === 429)
        throw new Problem(
          429,
          "AI feedback is busy or out of quota. Try again later.",
        );
      if ([401, 403, 404].includes(upstream.status))
        throw new Problem(
          503,
          "AI feedback needs an administrator to check the API key and model access.",
        );
      throw new Problem(
        502,
        "Couldn’t review this audio. Try a shorter passage.",
      );
    }
    const feedback = readFeedback(await upstream.json(), duration, differences);
    need(feedback, 502, "The review was incomplete. Try a shorter passage.");
    return json(feedback);
  } catch (e) {
    if (e instanceof Problem) return json({ error: e.message }, e.status);
    return json(
      { error: "The AI review was interrupted. Try again later." },
      503,
    );
  }
}
