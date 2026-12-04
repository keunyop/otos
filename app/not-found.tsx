import Link from "next/link";
export default function NotFound() {
  return (
    <main>
      <h1>Page unavailable</h1>
      <p>This song or setlist may have been removed.</p>
      <Link className="primary" href="/">
        Back to setlists
      </Link>
    </main>
  );
}
