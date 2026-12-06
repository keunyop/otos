"use client";
import { useState, useTransition } from "react";
import { Heart } from "lucide-react";
import { useRouter } from "next/navigation";
import { useSession } from "./session";
import { action, message } from "./client";
export function LikeButton({
  id,
  likes,
  liked,
}: {
  id: string;
  likes: number;
  liked: boolean;
}) {
  const { run } = useSession(),
    router = useRouter();
  const [busy, setBusy] = useState(false),
    [pending, refresh] = useTransition(),
    [error, setError] = useState("");
  async function toggle() {
    setBusy(true);
    setError("");
    try {
      await action("library-like", { id, liked: !liked });
      refresh(() => router.refresh());
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        aria-pressed={liked}
        className="outline"
        disabled={busy || pending}
        onClick={() => run(toggle)}
      >
        <Heart fill={liked ? "currentColor" : "none"} />
        {liked ? "Unlike" : "Like"} · {likes}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
