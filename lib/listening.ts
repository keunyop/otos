export function listeningUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password)
      return url.href;
  } catch {}
  return null;
}

export function youtubeId(value: string) {
  const url = new URL(value);
  const host = url.hostname;
  const parts = url.pathname.split("/");
  let id: string | null = null;
  if (host === "youtu.be") id = parts[1];
  if (
    [
      "youtube.com",
      "www.youtube.com",
      "m.youtube.com",
      "music.youtube.com",
      "www.youtube-nocookie.com",
    ].includes(host)
  ) {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else if (["embed", "shorts", "live"].includes(parts[1])) id = parts[2];
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}
