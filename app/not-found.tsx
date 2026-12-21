import Link from "next/link";
export default function NotFound() {
  return (
    <main>
      <h1>Page unavailable</h1>
      <p>Check the link or ask the team owner for access.</p>
      <Link className="primary" href="/">
        Back to setlists
      </Link>
    </main>
  );
}
