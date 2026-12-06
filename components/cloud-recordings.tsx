"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "./session";
import { action, message } from "./client";
import type { Take } from "@/lib/takes";
export type CloudTake = { id: string; created_at: string };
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
      if (take.audio.size > 256 * 1024 * 1024)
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
        {saved ? "In your cloud" : busy ? "Uploading…" : "Upload to my cloud"}
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  );
}
export function CloudTakes({
  song,
  takes,
}: {
  song: string;
  takes: CloudTake[];
}) {
  const router = useRouter(),
    [error, setError] = useState("");
  if (!takes.length) return null;
  return (
    <section>
      <h3>My cloud recordings</h3>
      <ul>
        {takes.map((t) => (
          <li key={t.id}>
            <small>{new Date(t.created_at).toLocaleString("en-CA")}</small>
            <audio
              controls
              preload="none"
              src={"/api/recording/" + t.id}
              aria-label="Cloud recording"
            />
            <button
              className="textBtn danger"
              onClick={async () => {
                if (!confirm("Delete this cloud recording?")) return;
                try {
                  await action("delete-audio", { song, id: t.id });
                  router.refresh();
                } catch (e) {
                  setError(message(e));
                }
              }}
            >
              Delete cloud copy
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
