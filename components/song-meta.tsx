import { Files, Headphones, Heart } from "lucide-react";

export function SongMeta({
  pages,
  audio,
  likes,
  versions,
}: {
  pages: number;
  audio: boolean;
  likes?: number;
  versions?: { links: number; charts: number };
}) {
  return (
    <small className="songMeta">
      <span>
        <Files />
        {versions
          ? versions.charts + (versions.charts === 1 ? " chart" : " charts")
          : pages
            ? pages + (pages === 1 ? " page" : " pages")
            : "No sheets"}
      </span>
      {audio && (
        <span>
          <Headphones />
          {versions
            ? versions.links + (versions.links === 1 ? " link" : " links")
            : "Audio"}
        </span>
      )}
      {!!likes && (
        <span>
          <Heart />
          {likes}
          <span className="sr"> likes</span>
        </span>
      )}
    </small>
  );
}
