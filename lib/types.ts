export type Member = {
  id: string;
  name: string;
  email: string | null;
  username: string | null;
  setupUntil: number;
};
export type Team = { id: string; name: string; owner: string };
export type TeamSummary = Team & {
  joined: boolean;
  size: number;
  invited: boolean;
};
export type Teammate = { id: string; name: string };
export type Setlist = {
  team_id: string;
  team_name: string;
  team_owner: string;
  id: string;
  title: string;
  date: string;
  owner: string;
  count: number;
};
export type Song = {
  library_id: string;
  link_id: string | null;
  chart_id: string | null;
  link_label: string | null;
  chart_label: string | null;
  id: string;
  title: string;
  description: string;
  listening_url: string | null;
  owner: string;
  pages: string[];
  page_sizes?: Record<string, [number, number]> | null;
  likes: number;
  liked: boolean;
};
export type Note = { id: string; name: string; author: string; body: string };
export const longDate = (date: string) =>
  new Intl.DateTimeFormat("en-CA", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(date + "T12:00:00Z"));
export const vancouverToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Vancouver",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export const MAX_PAGES = 16;
export const MAX_BYTES = 20 * 1024 * 1024;
export const imageTypes = ["image/jpeg", "image/png", "image/webp"];
export const imageHelp =
  "Choose a JPEG, PNG or WebP image up to 20 MB. For HEIC photos, export as JPEG or use Most Compatible in iPhone camera settings.";
