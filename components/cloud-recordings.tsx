"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "./session";
import { action, message } from "./client";
import { Users } from "lucide-react";
import { saveReview, type Take } from "@/lib/takes";
import { maxRecordingBytes } from "@/lib/recording-file";
export type CloudTake = {
  id: string;
  owner: string;
  uploader: string;
  recordedAt: string;
};
export function UploadTake({ take }: { take: Take }) {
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
      <button className="outline" disabled={busy} onClick={() => run(upload)}>
        <Users />
        {busy ? "Sharing…" : "Share with band"}
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  );
}

export function RemoveSharedTake({
  song,
  shared,
  local,
}: {
  song: string;
  shared: CloudTake;
  local: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function remove() {
    if (
      !confirm(
        local
          ? "Remove this recording for everyone in the band? Your device copy will stay."
          : "Delete this recording for everyone in the band?",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await action("delete-audio", { song, id: shared.id });
      if (!local)
        await saveReview(shared.id, shared.owner, null).catch(() => {});
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button className="textBtn danger" disabled={busy} onClick={remove}>
        {busy ? "Removing…" : "Remove from band"}
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  );
}
