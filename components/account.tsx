"use client";
import { useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Mail,
  UserRound,
} from "lucide-react";
import type { Member } from "@/lib/types";
import {
  maxPasswordLength,
  minPasswordLength,
  usernameHint,
  usernamePattern,
  passwordHint,
} from "@/lib/credentials";
import { Modal } from "./modal";
import { action, message } from "./client";
import styles from "./account.module.css";

export type Entry = "login" | "register" | "profile";
const steps = {
  login: ["Sign in", "Sign in"],
  email: ["Sign in", "Send code"],
  register: ["Create account", "Send code"],
  verify: ["Check your email", "Verify and sign in"],
  create: ["Check your email", "Verify and create account"],
  finish: ["Create account", "Create account"],
  existing: ["Welcome back", "Continue"],
  setup: ["Set up username", "Save and continue"],
  profile: ["Account settings", "Save name"],
  connect: ["Connect email", "Send code"],
  confirm: ["Check your email", "Verify and connect"],
  reverify: ["Verify your email", "Continue"],
  reset: ["Reset password", "Reset and sign out"],
};
type Step = keyof typeof steps;

function Password({ create = false }: { create?: boolean }) {
  const [visible, setVisible] = useState(false);
  return (
    <>
      <label htmlFor="account-password">
        {create ? "New password" : "Password"}
      </label>
      <div className={styles.password}>
        <input
          id="account-password"
          name="password"
          type={visible ? "text" : "password"}
          autoComplete={create ? "new-password" : "current-password"}
          minLength={create ? minPasswordLength : undefined}
          maxLength={maxPasswordLength}
          aria-describedby={create ? "password-hint" : undefined}
          required
        />
        <button
          type="button"
          className="textBtn"
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {create && <small id="password-hint">{passwordHint}</small>}
    </>
  );
}

export function AccountDialog({
  entry,
  user,
  emailEnabled,
  close,
}: {
  entry: Entry;
  user: Member | null;
  emailEnabled: boolean;
  close: (refresh?: boolean) => void;
}) {
  const [step, setStep] = useState<Step>(entry);
  const [email, setEmail] = useState(user?.email ?? "");
  const [displayName, setDisplayName] = useState(user?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const otpInput = useRef<HTMLInputElement>(null);
  const verifiedCode = useRef("");
  const [title, submitLabel] = steps[step];
  const signingIn = step === "login" || step === "email";
  const canResend =
    step === "verify" ||
    step === "create" ||
    step === "reverify" ||
    step === "reset";
  const verifying = canResend || step === "confirm";
  const address = email.trim().toLowerCase();

  function show(next: Step, info = "") {
    if (next !== "finish") verifiedCode.current = "";
    setError("");
    setNotice(info);
    setStep(next);
  }
  async function perform(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await task();
    } catch (e) {
      setError(message(e));
      requestAnimationFrame(() => otpInput.current?.select());
    } finally {
      setBusy(false);
    }
  }
  function send(next: "verify" | "create" | "reverify" | "reset") {
    return perform(async () => {
      await action(next === "reset" ? "send-reset-code" : "send-code", {
        email: address,
      });
      if (step === next && otpInput.current) {
        otpInput.current.value = "";
        setNotice("New code sent. Use the latest email.");
        requestAnimationFrame(() => otpInput.current?.focus());
      } else show(next);
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (step === "email" || step === "register") {
      void send(step === "register" ? "create" : "verify");
      return;
    }
    void perform(async () => {
      switch (step) {
        case "login":
          await action("sign-in", data);
          break;
        case "verify":
        case "create":
        case "reverify":
        case "finish": {
          const registering = step === "create" || step === "finish";
          const result = await action("check-code", {
            email: address,
            otp: step === "finish" ? verifiedCode.current : data.otp,
            displayName: displayName.trim(),
            intent: registering ? "create" : "sign-in",
          });
          if (result.needsAccount) {
            verifiedCode.current = String(data.otp);
            show("finish");
            return;
          }
          if (!result.hasUsername && (registering || step === "reverify")) {
            show(
              "setup",
              result.created
                ? "Account created."
                : registering
                  ? "Signed in to your existing account."
                  : "Email verified.",
            );
            return;
          }
          if (registering && !result.created) {
            show("existing");
            return;
          }
          break;
        }
        case "setup":
          await action("setup-username", { ...data, email: address });
          break;
        case "profile":
          await action("update-name", { displayName });
          break;
        case "connect":
          await action("send-link-code", { ...data, email: address });
          show("confirm");
          return;
        case "confirm":
          await action("link-email", { ...data, email: address });
          break;
        case "reset":
          await action("reset-password", data);
          window.location.replace("/");
          return;
      }
      close(true);
    });
  }

  return (
    <Modal
      className={styles.account}
      title={title}
      key={step}
      close={() => {
        if (!busy) close(step === "setup" || step === "existing");
      }}
    >
      <form onSubmit={submit} aria-busy={busy}>
        <fieldset disabled={busy}>
          {signingIn && emailEnabled && (
            <div
              className={styles.methods}
              role="group"
              aria-label="Sign-in method"
            >
              <button
                type="button"
                aria-pressed={step === "login"}
                onClick={() => show("login")}
              >
                <UserRound /> Username
              </button>
              <button
                type="button"
                aria-pressed={step === "email"}
                onClick={() => show("email")}
              >
                <Mail /> Email code
              </button>
            </div>
          )}
          {step === "email" && (
            <p>
              Sign in with a code. You can set up a username or reset your
              password in Account settings.
            </p>
          )}
          {step === "existing" && (
            <p>
              You already have an account with <strong>{address}</strong>.
              You’re signed in with your saved name and teams.
            </p>
          )}
          {step === "register" && (
            <p>
              Verify your email, then choose a username and password for next
              time.
            </p>
          )}
          {step === "connect" && (
            <p>
              Add an unused email to sign in either way. You’ll keep your
              username and teams. Other devices will be signed out.
            </p>
          )}
          {step === "finish" && (
            <p>
              <strong>{address}</strong> is verified. Add your name to create a
              new account with this email.
            </p>
          )}
          {step === "profile" && user && (
            <div className={styles.identity}>
              {user.username && (
                <p>
                  <UserRound /> <span>{user.username}</span>
                </p>
              )}
              {user.email && (
                <p>
                  <Mail /> <span>{user.email}</span>
                </p>
              )}
            </div>
          )}
          {(step === "register" || step === "finish" || step === "profile") && (
            <>
              <label htmlFor="display-name">Display name</label>
              <input
                id="display-name"
                data-initial-focus
                autoComplete="name"
                placeholder="What your band calls you"
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                pattern=".*\S.*"
              />
            </>
          )}
          {(step === "email" || step === "register" || step === "connect") && (
            <label>
              Email
              <input
                data-initial-focus={step === "register" ? undefined : ""}
                type="email"
                name="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                maxLength={254}
              />
            </label>
          )}
          {step === "setup" && (
            <p>Skip the code next time. You can still sign in by email.</p>
          )}
          {(step === "login" || step === "setup") && (
            <>
              <label htmlFor="account-username">Username</label>
              <input
                id="account-username"
                name="username"
                data-initial-focus
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={28}
                pattern={usernamePattern}
                title={usernameHint}
                aria-describedby={
                  step === "setup" ? "username-hint" : undefined
                }
              />
              {step === "setup" && (
                <small id="username-hint">{usernameHint}</small>
              )}
            </>
          )}
          {verifying && (
            <>
              <p>
                Enter the code sent to <strong>{address}</strong>. It expires in
                5 minutes.
              </p>
              {step === "confirm" && (
                <small>
                  Already signed up with that email? Use another address to
                  connect this account.
                </small>
              )}
              <label>
                Six-digit code
                <input
                  className={styles.otp}
                  data-initial-focus
                  ref={otpInput}
                  name="otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                />
              </label>
            </>
          )}
          {(step === "login" ||
            step === "connect" ||
            step === "setup" ||
            step === "reset") && (
            <Password create={step === "setup" || step === "reset"} />
          )}
          {step === "reset" && (
            <p>You’ll be signed out on every device, including this one.</p>
          )}
          {step === "login" && emailEnabled && (
            <button
              type="button"
              className={styles.recover}
              onClick={() => show("email")}
            >
              Forgot your password?
            </button>
          )}
          {error && <p role="alert">{error}</p>}
          {error && step === "finish" && (
            <button
              type="button"
              className="textBtn wide"
              onClick={() => show("register")}
            >
              Request a new code
            </button>
          )}
          {notice && (
            <p role="status">
              <Check size={16} /> {notice}
            </p>
          )}
          <button className="primary wide">
            {busy ? "Please wait…" : submitLabel}{" "}
            {!busy && step !== "profile" && <ArrowRight />}
          </button>
          {step === "profile" && user && (
            <>
              {emailEnabled && (
                <div className={styles.section}>
                  {!user.email ? (
                    <button
                      type="button"
                      className="outline wide"
                      onClick={() => show("connect")}
                    >
                      <Mail /> Connect email sign-in
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="outline wide"
                        onClick={() => {
                          if (user.username) void send("reset");
                          else if (Date.now() < user.setupUntil) show("setup");
                          else void send("reverify");
                        }}
                      >
                        <KeyRound />{" "}
                        {user.username ? "Reset password" : "Set up username"}
                      </button>
                      <small>
                        {user.username
                          ? "We’ll send you a code to reset your password."
                          : "Keep email sign-in and add a password for next time."}
                      </small>
                    </>
                  )}
                </div>
              )}
              <div className={styles.section}>
                <button
                  type="button"
                  className="textBtn wide"
                  onClick={() =>
                    perform(async () => {
                      await action("revoke-sessions");
                      setNotice("Signed out on other devices.");
                    })
                  }
                >
                  Sign out on other devices
                </button>
                <button
                  type="button"
                  className="textBtn wide danger"
                  onClick={() =>
                    perform(async () => {
                      await action("sign-out");
                      window.location.replace("/");
                    })
                  }
                >
                  <LogOut /> Sign out
                </button>
              </div>
            </>
          )}
          {signingIn &&
            (emailEnabled ? (
              <div className={styles.section}>
                New to okos?
                <button
                  type="button"
                  className="textBtn"
                  onClick={() => show("register")}
                >
                  Create account
                </button>
              </div>
            ) : (
              <p>Email codes and new accounts are temporarily unavailable.</p>
            ))}
          {(step === "register" || step === "finish") && (
            <div className={styles.section}>
              Already have an account?
              <button
                type="button"
                className="textBtn"
                onClick={() => show("login")}
              >
                Sign in
              </button>
            </div>
          )}
          {step === "setup" && (
            <button
              type="button"
              className="textBtn wide"
              onClick={() => close(true)}
            >
              Continue with email only
            </button>
          )}
          {canResend && (
            <div className={styles.codeActions}>
              <button
                type="button"
                className="textBtn"
                onClick={() =>
                  show(
                    step === "verify"
                      ? "email"
                      : step === "create"
                        ? "register"
                        : "profile",
                  )
                }
              >
                {step === "verify" || step === "create"
                  ? "Edit email"
                  : "Back to account"}
              </button>
              <button
                type="button"
                className="textBtn"
                onClick={() => send(step)}
              >
                Resend code
              </button>
            </div>
          )}
          {(step === "connect" || step === "confirm") && (
            <button
              type="button"
              className="textBtn wide"
              onClick={() => show(step === "confirm" ? "connect" : "profile")}
            >
              {step === "confirm"
                ? "Change email or resend code"
                : "Back to account"}
            </button>
          )}
        </fieldset>
      </form>
    </Modal>
  );
}
