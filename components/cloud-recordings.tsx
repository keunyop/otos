"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "./session";
import { action, message } from "./client";
import { TakePlayer } from "./practice-review";
import { saveReview, type Take } from "@/lib/takes";
import { maxRecordingBytes } from "@/lib/recording-file";
export type CloudTake = {
  id: string;
  owner: string;
  uploader: string;
  recordedAt: string;
};
export function UploadTake({ take, saved }: { take: Take; saved: boolean }) {
  const { run } = useSession(),
    router = useRouter(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function upload() {
    setBusy(true);
    setError("");
    try {
      const mime = take.audio.type.split(";")[0].toLowerCase();
      if (take.audio.size > maxRecordingBytes)
        throw Error("Choose a recording under 256 MB.");
      const hash = await crypto.subtle.digest(
        "SHA-256",
        await take.audio.arrayBuffer(),
      );
      const checksum = btoa(String.fromCharCode(...new Uint8Array(hash)));
      const data = { song: take.song, id: take.id };
      const grant = await action("prepare-audio", {
        ...data,
        mime,
        checksum,
        size: take.audio.size,
      });
      if (!grant.ready) {
        const form = new FormData();
        for (const [k, v] of Object.entries(grant.fields))
          form.append(k, String(v));
        form.append("file", take.audio, "recording");
        await fetch(grant.url, {
          method: "POST",
          mode: "no-cors",
          credentials: "omit",
          body: form,
        });
        await action("verify-audio", data);
      }
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="outline"
        disabled={busy || saved}
        onClick={() => run(upload)}
      >
        {saved
          ? "Shared with members"
          : busy
            ? "Uploading…"
            : "Upload for members"}
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  );
}
export function CloudTakes({
  title,
  aiReady,
  song,
  takes,
}: {
  title: string;
  aiReady: boolean;
  song: string;
  takes: CloudTake[];
}) {
  const { user } = useSession();
  const router = useRouter(),
    [error, setError] = useState("");
  if (!takes.length) return null;
  return (
    <section>
      <h3>Band recordings</h3>
      <ul>
        {takes.map((t) => (
          <li key={t.id}>
            <strong>{t.uploader}</strong> <small>{t.recordedAt}</small>
            <TakePlayer
              id={t.id}
              src={"/api/recording/" + t.id}
              title={title}
              aiReady={aiReady}
            >
              {t.owner === user?.id && (
                <button
                  className="textBtn danger"
                  onClick={async () => {
                    if (!confirm("Delete this cloud recording?")) return;
                    try {
                      await action("delete-audio", { song, id: t.id });
                      await saveReview(t.id, t.owner, null).catch(() => {});
                      router.refresh();
                    } catch (e) {
                      setError(message(e));
                    }
                  }}
                >
                  Delete cloud copy
                </button>
              )}
            </TakePlayer>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
