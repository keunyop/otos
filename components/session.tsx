"use client";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowUpRight,
  X,
  AudioLines,
  UserRound,
  LogOut,
  Library,
  ListMusic,
} from "lucide-react";
import { action, message } from "./client";
import type { Member } from "@/lib/types";
type Session = { user: Member | null; run: (fn?: () => void) => void };
const Context = createContext<Session>({ user: null, run: () => {} });
export const useSession = () => useContext(Context);
export function Modal({
  title,
  className,
  heading,
  headerAction,
  onKeyDown,
  close,
  children,
}: {
  title: string;
  className?: string;
  heading?: ReactNode;
  headerAction?: ReactNode;
  onKeyDown?: React.KeyboardEventHandler<HTMLDialogElement>;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current;
    d?.showModal();
    d?.querySelector<HTMLElement>("[data-initial-focus]")?.focus({
      preventScroll: true,
    });
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={title}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="modalHead">
        {heading ?? <h2>{title}</h2>}
        {headerAction}
        <button
          type="button"
          className="icon"
          data-initial-focus={heading ? "" : undefined}
          aria-label="Close dialog"
          onClick={close}
        >
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function PrivateSet({ home = false }: { home?: boolean }) {
  const { run } = useSession();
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
            Sign in or join <ArrowUpRight />
          </button>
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

type Mode = "email" | "code" | "legacy" | "profile" | "connect" | "confirm";
const headings = {
  email: "Sign in or join okos",
  code: "Check your email",
  legacy: "Username sign-in",
  profile: "Account settings",
  connect: "Connect your email",
  confirm: "Verify your email",
};

export function Shell({
  user,
  emailEnabled,
  children,
}: {
  user: Member | null;
  emailEnabled: boolean;
  children: ReactNode;
}) {
  const [mode, setMode] = useState<Mode | null>(null),
    [email, setEmail] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const pending = useRef<(() => void) | null>(null),
    router = useRouter();
  const library = usePathname().startsWith("/songs");
  function show(next: Mode | null) {
    setMode(next);
    setError("");
    setNotice("");
    if (!next) {
      setEmail("");
      pending.current = null;
    }
  }
  function open(fn?: () => void) {
    pending.current = fn ?? null;
    show(emailEnabled ? "email" : "legacy");
  }
  async function perform(name: string, data: object = {}) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action(name, data);
      if (name === "send-code" || name === "send-link-code") {
        show(name === "send-code" ? "code" : "confirm");
        return;
      }
      if (name === "revoke-sessions") {
        setNotice("Signed out on other devices.");
        return;
      }
      if (name === "sign-out") {
        window.location.replace("/");
        return;
      }
      const next = pending.current;
      show(null);
      router.refresh();
      next?.();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mode) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const names = {
      email: "send-code",
      code: "check-code",
      legacy: "sign-in",
      profile: "update-name",
      connect: "send-link-code",
      confirm: "link-email",
    };
    void perform(names[mode], { ...data, email });
  }
  return (
    <Context.Provider value={{ user, run: (fn) => (user ? fn?.() : open(fn)) }}>
      <header className="mast" data-member={user ? "true" : undefined}>
        <div className="mastInner">
          <Link href="/" className="brand" aria-label="okos home">
            <AudioLines aria-hidden="true" />
            okos
          </Link>
          <span className="brandline">One King! One Sound~</span>
          <nav aria-label="Main">
            <Link href="/" aria-current={!library ? "location" : undefined}>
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
          </nav>
          {user ? (
            <button
              className="account"
              onClick={() => show("profile")}
              aria-label={"Account settings for " + user.name}
              aria-haspopup="dialog"
            >
              <UserRound size={16} />
              <span>{user.name}</span>
            </button>
          ) : (
            <button className="account" onClick={() => open()}>
              Sign in <ArrowUpRight size={16} />
            </button>
          )}
        </div>
      </header>
      {children}
      {mode && (
        <Modal
          title={headings[mode]}
          key={mode}
          close={() => {
            if (!busy) show(null);
          }}
        >
          <form onSubmit={submit}>
            <fieldset disabled={busy}>
              {(mode === "email" || mode === "connect") && (
                <>
                  <p>
                    {mode === "connect"
                      ? "Use an email you haven’t used with okos. Once verified, you’ll sign in by email and keep your teams and songs."
                      : "We’ll send a one-time code. If you’re new, verifying your email creates your account."}
                  </p>
                  <label>
                    Email
                    <input
                      data-initial-focus
                      type="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      maxLength={254}
                    />
                  </label>
                </>
              )}
              {mode === "legacy" && (
                <label>
                  Username
                  <input
                    name="username"
                    data-initial-focus
                    autoComplete="username"
                    required
                    maxLength={28}
                    autoCapitalize="none"
                  />
                </label>
              )}
              {(mode === "legacy" || mode === "connect") && (
                <label>
                  Current password
                  <input
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    required
                  />
                </label>
              )}
              {(mode === "code" || mode === "confirm") && (
                <>
                  <p>
                    Enter the code sent to <strong>{email}</strong>. It expires
                    in five minutes.
                  </p>
                  {mode === "confirm" && (
                    <small>
                      Already using this address on okos? Choose another email
                      to connect this account.
                    </small>
                  )}
                  <label>
                    Six-digit code
                    <input
                      className="otp"
                      data-initial-focus
                      name="otp"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                    />
                  </label>
                  {mode === "code" && (
                    <label>
                      Name <em>For new accounts</em>
                      <input
                        name="displayName"
                        autoComplete="name"
                        placeholder="What your band calls you"
                        maxLength={80}
                      />
                    </label>
                  )}
                </>
              )}
              {mode === "profile" && user && (
                <>
                  {user.email && <p>{user.email}</p>}
                  <label>
                    Name
                    <input
                      autoComplete="name"
                      name="displayName"
                      maxLength={80}
                      defaultValue={user.name}
                      required
                    />
                  </label>
                </>
              )}
              {error && <p role="alert">{error}</p>}
              {notice && <p role="status">{notice}</p>}
              <button className="primary wide">
                {busy
                  ? "Please wait…"
                  : {
                      email: "Send code",
                      connect: "Send code",
                      confirm: "Verify and connect",
                      code: "Continue",
                      legacy: "Sign in",
                      profile: "Save name",
                    }[mode]}
              </button>
              {mode === "profile" ? (
                <>
                  {!user?.email && emailEnabled && (
                    <button
                      type="button"
                      className="outline wide"
                      onClick={() => show("connect")}
                    >
                      Connect email sign-in
                    </button>
                  )}
                  <button
                    type="button"
                    className="textBtn wide"
                    onClick={() => perform("revoke-sessions")}
                  >
                    Sign out on other devices
                  </button>
                  <button
                    type="button"
                    className="textBtn wide"
                    onClick={() => perform("sign-out")}
                  >
                    <LogOut size={16} /> Sign out
                  </button>
                </>
              ) : !emailEnabled ? (
                <p>
                  New accounts will be available when email sign-in is
                  connected.
                </p>
              ) : (
                <button
                  type="button"
                  className="textBtn wide"
                  onClick={() =>
                    show(
                      mode === "email"
                        ? "legacy"
                        : mode === "confirm"
                          ? "connect"
                          : mode === "connect"
                            ? "profile"
                            : "email",
                    )
                  }
                >
                  {mode === "email"
                    ? "Use an existing username"
                    : mode === "legacy"
                      ? "Use email instead"
                      : mode === "connect"
                        ? "Back to account"
                        : "Change email or request a new code"}
                </button>
              )}
            </fieldset>
          </form>
        </Modal>
      )}
    </Context.Provider>
  );
}
