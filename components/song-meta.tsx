import { Files, Headphones, Heart } from "lucide-react";

export function SongMeta({
  pages,
  audio,
  likes,
}: {
  pages: number;
  audio: boolean;
  likes: number;
}) {
  return (
    <small className="songMeta">
      <span>
        <Files />
        {pages ? pages + (pages === 1 ? " page" : " pages") : "No sheets"}
      </span>
      {audio && (
        <span>
          <Headphones />
          Audio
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
