"use client";
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowUpRight,
  AudioLines,
  UserRound,
  Library,
  ListMusic,
  UsersRound,
} from "lucide-react";
import type { Member } from "@/lib/types";
import { AccountDialog, type Entry } from "./account";
export { Modal } from "./modal";

type Session = {
  user: Member | null;
  run: (fn?: () => void) => void;
  register?: () => void;
};
const Context = createContext<Session>({ user: null, run: () => {} });
export const useSession = () => useContext(Context);

export function PrivateSet({ home = false }: { home?: boolean }) {
  const { run, register } = useSession();
  return (
    <main className="home">
      <section className="featured welcome">
        <div className="featuredText">
          <div className="kicker">
            <ListMusic size={17} /> Team setlists
          </div>
          <h1>
            {home ? "Ready for rehearsal?" : "Sign in to open this setlist"}
          </h1>
          <p>
            {home
              ? "Sign in to see your next service, or join your band with an invite code."
              : "Only members of this team can see the songs and band notes."}
          </p>
          <button className="darkButton" onClick={() => run()}>
            Sign in <ArrowUpRight />
          </button>
          {register && (
            <button className="textBtn" onClick={register}>
              Create account
            </button>
          )}
        </div>
        <div className="vinyl" aria-hidden="true">
          <div>
            <AudioLines />
            <i />
            okos
          </div>
        </div>
      </section>
      <Link className="back" href="/songs">
        <Library /> Browse the shared song library
      </Link>
    </main>
  );
}

export function Shell({
  user,
  emailEnabled,
  children,
}: {
  user: Member | null;
  emailEnabled: boolean;
  children: ReactNode;
}) {
  const [entry, setEntry] = useState<Entry | null>(null);
  const pending = useRef<(() => void) | null>(null);
  const router = useRouter();
  const path = usePathname();
  const library = path.startsWith("/songs");
  const teams = path === "/teams";
  function run(fn?: () => void) {
    if (user) return fn?.();
    pending.current = fn ?? null;
    setEntry("login");
  }
  function close(refresh = false) {
    const next = pending.current;
    pending.current = null;
    setEntry(null);
    if (refresh) {
      router.refresh();
      next?.();
    }
  }
  return (
    <Context.Provider
      value={{
        user,
        run,
        register: emailEnabled ? () => setEntry("register") : undefined,
      }}
    >
      <header className="mast" data-member={user ? "true" : undefined}>
        <div className="mastInner">
          <Link href="/" className="brand" aria-label="okos home">
            <AudioLines aria-hidden="true" />
            okos
          </Link>
          <span className="brandline">One King! One Sound~</span>
          <nav aria-label="Main">
            <Link
              href="/"
              aria-current={!library && !teams ? "location" : undefined}
            >
              <ListMusic size={18} /> Setlists
            </Link>
            <Link
              href="/songs"
              aria-label="Song library"
              aria-current={library ? "location" : undefined}
            >
              <Library size={18} />{" "}
              <span>
                <span>Song </span>library
              </span>
            </Link>
            {user && (
              <Link href="/teams" aria-current={teams ? "location" : undefined}>
                <UsersRound size={18} /> Teams
              </Link>
            )}
          </nav>
          {user ? (
            <button
              className="account"
              onClick={() => setEntry("profile")}
              aria-label={"Account settings for " + user.name}
              aria-haspopup="dialog"
            >
              <UserRound size={16} />
              <span>{user.name}</span>
            </button>
          ) : (
            <button
              className="account"
              aria-haspopup="dialog"
              onClick={() => run()}
            >
              Sign in <ArrowUpRight size={16} />
            </button>
          )}
        </div>
      </header>
      {children}
      {entry && (
        <AccountDialog
          entry={entry}
          user={user}
          emailEnabled={emailEnabled}
          close={close}
        />
      )}
    </Context.Provider>
  );
}
