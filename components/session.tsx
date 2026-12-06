"use client";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowUpRight, X, AudioLines, LogOut } from "lucide-react";
import { action, message } from "./client";
import type { Member } from "@/lib/types";
type Session = { user: Member | null; run: (fn: () => void) => void };
const Context = createContext<Session>({ user: null, run: () => {} });
export const useSession = () => useContext(Context);
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="modalHead">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon"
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
    [signup, setSignup] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const pending = useRef<(() => void) | null>(null),
    router = useRouter();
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
  async function logout() {
    setBusy(true);
    try {
      await action("sign-out");
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Context.Provider value={{ user, run: (fn) => (user ? fn() : open(fn)) }}>
      <header className="mast" data-member={user ? "true" : undefined}>
        <div className="mastInner">
          <Link href="/" className="brand" aria-label="okos home">
            <AudioLines aria-hidden="true" />
            okos
          </Link>
          <span className="brandline">One King! One Sound~</span>
          {user ? (
            <button
              className="account"
              onClick={logout}
              disabled={busy}
              aria-label={"Sign out as " + user.name}
            >
              <span>{user.name}</span>
              <LogOut size={16} />
            </button>
          ) : (
            <button className="account" onClick={() => open()}>
              Sign in <ArrowUpRight size={16} />
            </button>
          )}
        </div>
      </header>
      {error && !login && <p role="alert">{error}</p>}
      {children}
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
              />
            </label>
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
