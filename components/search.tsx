import Link from "next/link";
import { Search, X } from "lucide-react";

export function SearchForm({
  library = false,
  query,
  view = "all",
}: {
  library?: boolean;
  query: string;
  view?: string;
}) {
  const target = library ? "/songs" : "/#all-setlists";
  const label = library
    ? "Search by song title"
    : "Search by setlist or song title";
  return (
    <form action={target} role="search" className="setSearch">
      {view !== "all" && <input type="hidden" name="view" value={view} />}
      <div className="searchField">
        <Search size={18} />
        <input
          key={query}
          aria-label={label}
          type="search"
          name="q"
          defaultValue={query}
          placeholder={
            library ? "Search song titles" : "Find setlists or songs"
          }
          maxLength={160}
        />
      </div>
      <button className="outline">Search</button>
      {query && (
        <Link
          className="textBtn"
          href={view === "all" ? target : "/?view=" + view + "#all-setlists"}
        >
          <X /> Clear search
        </Link>
      )}
    </form>
  );
}
