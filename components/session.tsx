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
export function Shell({
  user,
  children,
}: {
  user: Member | null;
  children: ReactNode;
}) {
  const [login, setLogin] = useState(false),
    [profile, setProfile] = useState(false),
    [signup, setSignup] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const pending = useRef<(() => void) | null>(null),
    router = useRouter();
  const library = usePathname().startsWith("/songs");
  function dismiss() {
    if (!busy) {
      setLogin(false);
      pending.current = null;
      setError("");
    }
  }
  function open(fn?: () => void) {
    pending.current = fn ?? null;
    setSignup(false);
    setError("");
    setLogin(true);
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    try {
      await action(signup ? "sign-up" : "sign-in", data);
      setLogin(false);
      const next = pending.current;
      pending.current = null;
      router.refresh();
      next?.();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const displayName = new FormData(event.currentTarget).get("displayName");
    setBusy(true);
    setError("");
    try {
      await action("update-name", { displayName });
      setProfile(false);
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      await action("sign-out");
      setProfile(false);
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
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
              onClick={() => {
                setError("");
                setProfile(true);
              }}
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
      {error && !login && !profile && <p role="alert">{error}</p>}
      {children}
      {profile && user && (
        <Modal
          title="Account settings"
          close={() => {
            if (!busy) {
              setProfile(false);
              setError("");
            }
          }}
        >
          <form onSubmit={saveName}>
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
            {error && <p role="alert">{error}</p>}
            <button className="primary wide" disabled={busy}>
              Save name
            </button>
          </form>
          <button className="textBtn wide" onClick={logout} disabled={busy}>
            <LogOut size={16} />
            Sign out
          </button>
        </Modal>
      )}
      {login && (
        <Modal
          title={signup ? "Create an account" : "Sign in to okos"}
          close={dismiss}
        >
          <form onSubmit={submit}>
            {signup && (
              <label>
                Name
                <input
                  name="displayName"
                  autoComplete="name"
                  maxLength={80}
                  required
                />
              </label>
            )}
            <label>
              Username
              <input
                name="username"
                autoComplete="username"
                required
                minLength={3}
                maxLength={28}
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby={signup ? "username-help" : undefined}
              />
            </label>
            {signup && (
              <small id="username-help">
                Use 3–28 letters, numbers or underscores.
              </small>
            )}
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={signup ? "new-password" : "current-password"}
                required
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="primary wide" disabled={busy}>
              {busy ? "Please wait…" : signup ? "Create account" : "Sign in"}
            </button>
            <button
              type="button"
              className="textBtn wide"
              onClick={() => {
                setSignup(!signup);
                setError("");
              }}
            >
              {signup
                ? "Already have an account? Sign in"
                : "New to okos? Create an account"}
            </button>
          </form>
        </Modal>
      )}
    </Context.Provider>
  );
}
