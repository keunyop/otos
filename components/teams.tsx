"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Check, Copy, Plus, Settings2, UsersRound } from "lucide-react";
import type { Team, Teammate } from "@/lib/types";
import { action, message } from "./client";
import { Modal } from "./session";

function useTeams() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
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
        router.push(result.id ? "/?team=" + result.id : "/");
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, submit };
}
export function TeamBar({ teams, active }: { teams: Team[]; active: Team }) {
  const { busy, error, submit } = useTeams();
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
          <Settings2 /> Teams
        </Link>
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
export function JoinTeam() {
  const [create, setCreate] = useState(false);
  const { busy, error, submit } = useTeams();
  function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void submit(
      create ? "create" : "join",
      Object.fromEntries(new FormData(e.currentTarget)),
    );
  }
  return (
    <form onSubmit={send} className="joinForm">
      <h2>{create ? "Create a team" : "Join a team"}</h2>
      <p>
        {create
          ? "As owner, you can invite your band and manage setlists."
          : "Ask the team owner for a single-use invite code."}
      </p>
      <label key={String(create)}>
        {create ? "Team name" : "Invite code"}
        <input
          name={create ? "name" : "code"}
          autoComplete="off"
          autoCapitalize="none"
          required
          maxLength={create ? 80 : 64}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button disabled={busy} className="primary">
          {create ? "Create team" : "Join team"}
        </button>
        <button
          type="button"
          disabled={busy}
          className="textBtn"
          onClick={() => setCreate(!create)}
        >
          {create ? (
            "Use invite code"
          ) : (
            <>
              <Plus /> Create a team
            </>
          )}
        </button>
      </div>
    </form>
  );
}
type Change = { type: "remove" | "transfer" | "leave"; person: Teammate };
export function ManageTeam({
  team,
  roster,
  canManage,
  joined,
  me,
}: {
  team: Team;
  roster: Teammate[];
  canManage: boolean;
  joined: boolean;
  me: string;
}) {
  const [confirm, setConfirm] = useState<Change | null>(null);
  const [code, setCode] = useState(""),
    [copied, setCopied] = useState(false);
  const { busy, submit, error } = useTeams();
  const [notice, setNotice] = useState("");
  const change = (name: string, data: object = {}, text = "") => {
    setNotice("");
    void submit(name, { team: team.id, ...data }, (result) => {
      setConfirm(null);
      if (["invite", "revoke", "transfer"].includes(name)) {
        setCode(result.code ?? "");
        setCopied(false);
      }
      setNotice(text);
    });
  };
  return (
    <section className="teamDetails">
      <h2>{team.name}</h2>
      {canManage && (
        <>
          <details>
            <summary>Rename team</summary>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                change(
                  "rename",
                  Object.fromEntries(new FormData(event.currentTarget)),
                  "Team name saved.",
                );
              }}
            >
              <label>
                Team name
                <input
                  name="name"
                  defaultValue={team.name}
                  maxLength={80}
                  required
                />
              </label>
              <button className="outline" disabled={busy}>
                Save name
              </button>
            </form>
          </details>
          <p>
            One person can use each code within 24 hours. A new code cancels the
            previous one.
          </p>
          <div className="actions">
            <button
              className="primary"
              disabled={busy}
              onClick={() => change("invite")}
            >
              New invite code
            </button>
            <button
              className="textBtn"
              disabled={busy}
              onClick={() => change("revoke", {}, "Invite cancelled.")}
            >
              Cancel invite
            </button>
          </div>
          {code && (
            <div className="teamBar">
              <input
                readOnly
                value={code}
                aria-label="Invite code to share"
                onFocus={(e) => e.target.select()}
              />
              <button
                className="icon"
                aria-label={copied ? "Copied" : "Copy invite code"}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(code);
                    setCopied(true);
                  } catch {
                    setNotice("Select the invite code and copy it.");
                  }
                }}
              >
                {copied ? <Check /> : <Copy />}
              </button>
            </div>
          )}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && !confirm && <p role="alert">{error}</p>}
      <h3>Members · {roster.length}</h3>
      <ul className="index">
        {roster.map((person) => (
          <li className="memberRow" key={person.id}>
            <strong>
              {person.name}
              {person.id === me && " (you)"}
            </strong>
            {team.owner === person.id ? (
              <small>Owner</small>
            ) : (
              <>
                {canManage && (
                  <button
                    className="textBtn"
                    disabled={busy}
                    onClick={() => setConfirm({ type: "transfer", person })}
                  >
                    Make owner
                  </button>
                )}
                {canManage && person.id !== me && (
                  <button
                    className="textBtn danger"
                    disabled={busy}
                    onClick={() => setConfirm({ type: "remove", person })}
                  >
                    Remove
                  </button>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      {joined && team.owner !== me && (
        <button
          className="textBtn danger"
          disabled={busy}
          onClick={() =>
            setConfirm({ type: "leave", person: { id: me, name: "You" } })
          }
        >
          Leave team
        </button>
      )}
      {confirm && (
        <Modal
          title={
            {
              transfer: "Transfer ownership?",
              remove: "Remove member?",
              leave: "Leave team?",
            }[confirm.type]
          }
          close={() => {
            if (!busy) setConfirm(null);
          }}
        >
          <p>
            {confirm.type === "transfer"
              ? confirm.person.name +
                " will own " +
                team.name +
                " and manage its setlists and members."
              : confirm.person.name +
                " will lose access to all setlists in " +
                team.name +
                "."}
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button
              className="outline"
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              Cancel
            </button>
            <button
              className="destructive"
              disabled={busy}
              onClick={() =>
                change(confirm.type, { member: confirm.person.id })
              }
            >
              Confirm
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
