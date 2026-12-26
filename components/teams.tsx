"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crown,
  Ellipsis,
  KeyRound,
  ListMusic,
  LockKeyhole,
  LogOut,
  Pencil,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  UserMinus,
  UserPlus,
  UsersRound,
} from "lucide-react";
import type { Team, TeamSummary, Teammate } from "@/lib/types";
import { action, message } from "./client";
import { Modal } from "./modal";
import styles from "./teams.module.css";

function useTeams(teamPath = "/") {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  async function submit(
    name: string,
    data: object,
    done?: (result: { code?: string }) => void,
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await action(name + "-team", data);
      done?.(result);
      if (result.id || name === "leave")
        router.push(result.id ? teamPath + "?team=" + result.id : "/");
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, submit, clearError: () => setError("") };
}

export function TeamBar({
  teams,
  active,
  library = false,
}: {
  teams: Team[];
  active: Team;
  library?: boolean;
}) {
  const { busy, error, submit } = useTeams(library ? "/songs" : "/");
  return (
    <>
      <div className="teamBar">
        <UsersRound size={20} />
        <select
          aria-label="Current team"
          value={active.id}
          disabled={busy}
          onChange={(e) => submit("select", { team: e.target.value })}
        >
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <Link className="textBtn" href={"/teams?team=" + active.id}>
          <Settings2 /> Manage
        </Link>
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

type Entry = "join" | "create";
const entryTitle = { join: "Join a team", create: "Create a team" };

function TeamForm({
  mode,
  team,
  onSuccess,
}: {
  mode: Entry;
  team?: Team;
  onSuccess?: () => void;
}) {
  const create = mode === "create";
  const { busy, error, submit } = useTeams();
  function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void submit(
      mode,
      { ...Object.fromEntries(new FormData(e.currentTarget)), team: team?.id },
      onSuccess,
    );
  }
  return (
    <form onSubmit={send} className={styles.form}>
      <p>
        {create ? (
          "You’ll own this team and can invite your band to its setlists."
        ) : team ? (
          <>
            Enter the invite code for <strong>{team.name}</strong>.
          </>
        ) : (
          "Enter the single-use invite code from your team owner."
        )}
      </p>
      <label>
        {create ? "Team name" : "Invite code"}
        <input
          data-initial-focus
          name={create ? "name" : "code"}
          autoComplete="off"
          autoCapitalize={create ? "words" : "none"}
          spellCheck={false}
          required
          maxLength={create ? 80 : 64}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} className="primary wide">
        {busy ? "Please wait…" : create ? "Create team" : "Join team"}
      </button>
    </form>
  );
}

export function JoinTeam() {
  const [mode, setMode] = useState<Entry>("join");
  return (
    <section className={styles.onboarding}>
      <UsersRound size={28} />
      <h2>{entryTitle[mode]}</h2>
      <TeamForm mode={mode} key={mode} />
      <button
        type="button"
        className="textBtn wide"
        onClick={() => setMode(mode === "create" ? "join" : "create")}
      >
        {mode === "create" ? (
          <>
            <KeyRound /> Join with code
          </>
        ) : (
          <>
            <Plus /> Create a team
          </>
        )}
      </button>
    </section>
  );
}

function EntryButton({ mode, team }: { mode: Entry; team?: Team }) {
  const [open, setOpen] = useState(false);
  const create = mode === "create";
  return (
    <>
      <button
        className={create ? "primary" : "outline"}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {create ? (
          <>
            <Plus /> Create team
          </>
        ) : (
          <>
            <KeyRound /> {team ? "Join this team" : "Join with code"}
          </>
        )}
      </button>
      {open && (
        <Modal title={entryTitle[mode]} close={() => setOpen(false)}>
          <TeamForm mode={mode} team={team} onSuccess={() => setOpen(false)} />
        </Modal>
      )}
    </>
  );
}

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toUpperCase();
}

export function TeamsView({
  teams,
  admin,
  me,
  selected,
  activeId,
  children,
}: {
  teams: TeamSummary[];
  admin: boolean;
  me: string;
  selected: boolean;
  activeId?: string;
  children: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const title = admin ? "All teams" : "Your teams";
  const visible = teams.filter((team) =>
    team.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  if (!teams.length)
    return (
      <main className="narrow home">
        <h1>{title}</h1>
        <JoinTeam />
      </main>
    );
  return (
    <main className={styles.teams} data-selected={selected}>
      <div className={styles.heading}>
        <h1>{title}</h1>
        <div className={styles.actions}>
          <EntryButton mode="join" />
          <EntryButton mode="create" />
        </div>
      </div>
      <div className={styles.layout}>
        <nav className={styles.directory} aria-label="Team directory">
          <div className={styles.directoryHead}>
            <strong>Teams</strong>
            <span>{teams.length}</span>
          </div>
          {teams.length > 4 && (
            <div className={styles.search}>
              <Search size={18} />
              <input
                type="search"
                aria-label="Search teams"
                placeholder="Search teams"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
          )}
          <div className={styles.links}>
            {visible.map((team) => (
              <Link
                key={team.id}
                href={"/teams?team=" + team.id}
                aria-current={activeId === team.id ? "page" : undefined}
              >
                <span className={styles.mark} aria-hidden="true">
                  {initials(team.name)}
                </span>
                <span>
                  <strong>{team.name}</strong>
                  <small>
                    {team.size} {team.size === 1 ? "member" : "members"}
                    {" · "}
                    {team.owner === me
                      ? "Owner"
                      : team.joined
                        ? "Member"
                        : "Not joined"}
                  </small>
                </span>
                <ChevronRight size={18} />
              </Link>
            ))}
            {!visible.length && <p role="status">No matching teams.</p>}
          </div>
        </nav>
        <div className={styles.detail}>
          <Link href="/teams" className={styles.back}>
            <ChevronLeft size={18} /> {title}
          </Link>
          {children ?? (
            <div className={styles.onboarding}>
              <h2>This team is unavailable</h2>
              <Link className="textBtn" href="/teams">
                Choose another team
              </Link>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

type Panel =
  | { type: "rename" | "invite" | "leave" | "revoke" }
  | { type: "member" | "transfer" | "remove"; person: Teammate };
const titles = {
  rename: "Rename team",
  invite: "Invite a member",
  revoke: "Cancel invite?",
  member: "Manage member",
  transfer: "Transfer ownership?",
  remove: "Remove member?",
  leave: "Leave team?",
};
const confirmations = {
  transfer: ["Transfer ownership", "Ownership transferred."],
  remove: ["Remove member", "Member removed."],
  revoke: ["Cancel invite", "Invite cancelled."],
  leave: ["Leave team", ""],
};

export function ManageTeam({
  team,
  roster,
  canManage,
  me,
}: {
  team: TeamSummary;
  roster: Teammate[];
  canManage: boolean;
  me: string;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");
  const { busy, submit, error, clearError } = useTeams();
  const person = panel && "person" in panel ? panel.person : null;
  const confirm =
    panel &&
    (panel.type === "transfer" ||
      panel.type === "remove" ||
      panel.type === "revoke" ||
      panel.type === "leave")
      ? confirmations[panel.type]
      : null;
  function open(next: Panel | null) {
    if (busy) return;
    clearError();
    setNotice("");
    setPanel(next);
    if (!next) {
      setCode("");
      setCopied(false);
    }
  }
  function change(name: string, data: object = {}, text = "") {
    void submit(name, { team: team.id, ...data }, (result) => {
      if (result.code) {
        setCode(result.code);
        setCopied(false);
      } else {
        setPanel(null);
        setCode("");
        setNotice(text);
      }
    });
  }
  return (
    <section className={styles.panel} aria-label="Team details">
      <div className={styles.teamHead}>
        <div className={styles.role}>
          {team.owner === me ? (
            <>
              <Crown /> Owner
            </>
          ) : team.joined ? (
            <>
              <UsersRound /> Member
            </>
          ) : (
            <>
              <ShieldCheck /> Platform admin
            </>
          )}
        </div>
        <div className={styles.teamName}>
          <h2>{team.name}</h2>
          {canManage && (
            <button
              className="icon"
              aria-label="Rename team"
              title="Rename team"
              onClick={() => open({ type: "rename" })}
            >
              <Pencil />
            </button>
          )}
        </div>
        {!team.joined && (
          <p className={styles.lock}>
            <LockKeyhole size={16} />
            You can manage this team. Join to open its setlists.
          </p>
        )}
        <div className={styles.actions}>
          {team.joined ? (
            <Link className="primary" href={"/?team=" + team.id}>
              <ListMusic /> Open setlists <ArrowUpRight />
            </Link>
          ) : (
            <EntryButton mode="join" team={team} />
          )}
          {canManage && (
            <button
              className={team.joined ? "outline" : "primary"}
              onClick={() => open({ type: "invite" })}
            >
              <UserPlus /> {team.invited ? "Manage invite" : "Invite member"}
            </button>
          )}
        </div>
      </div>
      {notice && !panel && (
        <p className={styles.notice} role="status">
          <Check size={17} /> {notice}
        </p>
      )}
      <div className={styles.roster}>
        <h3>
          Members <span>{roster.length}</span>
        </h3>
        <ul>
          {roster.map((member) => (
            <li key={member.id}>
              <span className={styles.avatar} aria-hidden="true">
                {initials(member.name)}
              </span>
              <strong>
                {member.name}
                {member.id === me && <small> (you)</small>}
              </strong>
              {team.owner === member.id ? (
                <span className={styles.owner}>
                  <Crown size={15} /> Owner
                </span>
              ) : canManage ? (
                <button
                  className="textBtn"
                  aria-label={"Manage " + member.name}
                  aria-haspopup="dialog"
                  onClick={() => open({ type: "member", person: member })}
                >
                  <Ellipsis />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        {team.joined && team.owner !== me && (
          <button
            className="textBtn danger"
            onClick={() => open({ type: "leave" })}
          >
            <LogOut /> Leave team
          </button>
        )}
      </div>
      {panel && (
        <Modal
          key={panel.type}
          title={titles[panel.type]}
          close={() => open(null)}
        >
          {panel.type === "rename" ? (
            <form
              className={styles.form}
              onSubmit={(e) => {
                e.preventDefault();
                change(
                  "rename",
                  Object.fromEntries(new FormData(e.currentTarget)),
                  "Team name saved.",
                );
              }}
            >
              <label>
                Team name
                <input
                  name="name"
                  data-initial-focus
                  defaultValue={team.name}
                  maxLength={80}
                  required
                />
              </label>
              <button className="primary wide" disabled={busy}>
                Save name
              </button>
            </form>
          ) : panel.type === "invite" ? (
            <>
              <p>
                One person can join <strong>{team.name}</strong> with this code
                within 24 hours.
              </p>
              {code ? (
                <>
                  <label>
                    Copy this code before closing
                    <input
                      readOnly
                      value={code}
                      onFocus={(event) => event.target.select()}
                      aria-label="Invite code to share"
                    />
                  </label>
                  <button
                    className="primary wide"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(code);
                        setCopied(true);
                      } catch {
                        setNotice("Select the code above and copy it.");
                      }
                    }}
                  >
                    {copied ? (
                      <>
                        <Check /> Copied
                      </>
                    ) : (
                      <>
                        <Copy /> Copy invite code
                      </>
                    )}
                  </button>
                  {notice && <p role="status">{notice}</p>}
                </>
              ) : (
                <>
                  {team.invited && (
                    <p>
                      An invite is active. Replacing it will cancel the previous
                      code.
                    </p>
                  )}
                  <button
                    className="primary wide"
                    disabled={busy}
                    onClick={() => change("invite")}
                  >
                    {team.invited
                      ? "Replace invite code"
                      : "Create invite code"}
                  </button>
                </>
              )}
              {(team.invited || code) && (
                <button
                  className="textBtn wide danger"
                  disabled={busy}
                  onClick={() => open({ type: "revoke" })}
                >
                  Cancel invite
                </button>
              )}
            </>
          ) : panel.type === "member" ? (
            <>
              <p>
                <strong>{panel.person.name}</strong> · {team.name}
              </p>
              <button
                className="outline wide"
                onClick={() => open({ type: "transfer", person: panel.person })}
              >
                <Crown /> Make owner
              </button>
              {panel.person.id !== me && (
                <button
                  className="textBtn wide danger"
                  onClick={() => open({ type: "remove", person: panel.person })}
                >
                  <UserMinus /> Remove from team
                </button>
              )}
            </>
          ) : (
            <>
              <p>
                {panel.type === "transfer"
                  ? panel.person.name +
                    " will own " +
                    team.name +
                    " and manage its members and setlists. Any active invite will be cancelled."
                  : panel.type === "revoke"
                    ? "The current code will no longer let anyone join " +
                      team.name +
                      "."
                    : (person?.name ?? "You") +
                      " will lose access to all setlists in " +
                      team.name +
                      "."}
              </p>
              <div className="actions">
                <button
                  className="outline"
                  data-initial-focus
                  disabled={busy}
                  onClick={() =>
                    open(panel.type === "revoke" ? { type: "invite" } : null)
                  }
                >
                  {panel.type === "revoke" ? "Keep invite" : "Cancel"}
                </button>
                <button
                  className={
                    panel.type === "transfer" ? "primary" : "destructive"
                  }
                  disabled={busy}
                  onClick={() =>
                    change(panel.type, { member: person?.id }, confirm?.[1])
                  }
                >
                  {confirm?.[0]}
                </button>
              </div>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </section>
  );
}
