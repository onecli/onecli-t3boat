import { useCallback, useEffect, useRef, useState } from "react";
import { call, errorText } from "../api";
import { connectOnecli } from "../onecli";
import type { McpClient, OnecliView, Settings, UiState } from "../types";
import { AgentName, AgentNames } from "./AgentLogos";
import { Icon } from "./Icons";
import { Dots, useArmed } from "./common";
import { SubHeader } from "./SubHeader";

const CLIENTS: { id: McpClient; name: string }[] = [
  { id: "claudeCode", name: "Claude Code" },
  { id: "codex", name: "Codex" },
];

interface Props {
  state: UiState;
  /** rejects once the caller showed the error */
  onSave: (s: Settings) => Promise<void>;
  /** never rejects; errors are shown by the caller */
  onAddMcp: (client: McpClient) => Promise<void>;
  onError: (text: string) => void;
  onQuit: () => void;
  onBack: () => void;
}

export function SettingsView({ state, onSave, onAddMcp, onError, onQuit, onBack }: Props) {
  // optimistic while saving; the backend sends the new state before the save resolves
  const [saving, setSaving] = useState<Settings | null>(null);
  const s = saving ?? state.settings;

  // hidden by default so screen recordings don't leak the email
  const [showEmail, setShowEmail] = useState(false);
  const email = state.account?.identifier;
  const plan = state.account?.plan;

  const [adding, setAdding] = useState<McpClient | null>(null);
  const add = (client: McpClient) => {
    setAdding(client);
    onAddMcp(client).finally(() => setAdding(null));
  };
  const missing = CLIENTS.filter((c) => state.mcp[c.id] === null).map((c) => c.name);

  const change = (p: Partial<Settings>) => {
    const next = { ...s, ...p };
    setSaving(next);
    // either way the props now hold the latest confirmed settings
    const done = () => setSaving(null);
    onSave(next).then(done, done);
  };

  return (
    <div className="view">
      <SubHeader title="Settings" onBack={onBack} />
      <div className="view-body settings">
        <p className="hint">
          Machines sleep 3 minutes after their agents finish and wake by themselves when you use them in T3 Code.
        </p>
        <label className="setting setting-row">
          <span className="setting-name">Start at login</span>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={s.startAtLogin}
            disabled={saving !== null}
            onChange={(e) => change({ startAtLogin: e.target.checked })}
          />
        </label>
        <div className="setting">
          <span className="caption">mcp</span>
          <span className="setting-name">
            Let <AgentNames names={CLIENTS.map((c) => c.name)} /> control t3boat
          </span>
          <div className="mcp-buttons">
            {CLIENTS.map((c) => {
              const added = state.mcp[c.id];
              return added ? (
                <span key={c.id} className="mcp-added">
                  <Icon name="check" size={10} />
                  <span>
                    Added to <AgentName name={c.name} />
                  </span>
                </span>
              ) : (
                <button
                  key={c.id}
                  className="btn btn-sm btn-outline"
                  disabled={added === null || adding !== null}
                  aria-busy={adding === c.id}
                  onClick={() => add(c.id)}
                >
                  {adding === c.id ? (
                    <>
                      <Dots /> Adding…
                    </>
                  ) : (
                    <span>
                      Add to <AgentName name={c.name} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <span className="hint">
            {missing.length ? (
              <>
                <AgentNames names={missing} /> {missing.length === 1 ? "isn't" : "aren't"} installed on this computer
              </>
            ) : (
              "Their agents can then create, wake and send work to machines"
            )}
          </span>
        </div>
        <Onecli state={state} onError={onError} />
      </div>
      <div className="view-foot settings-foot">
        <span className="setting-value" title="Boat account">
          {email && (
            <button className="account-email" onClick={() => setShowEmail((v) => !v)}>
              {showEmail ? email : "Show email"}
            </button>
          )}
          {email && plan && " · "}
          {plan}
        </span>
        <button className="btn btn-sm btn-quiet" onClick={onQuit}>
          Quit t3boat
        </button>
      </div>
    </div>
  );
}

const ONECLI_INSTALL = "curl -fsSL https://onecli.sh/cli/install | sh";

/** OneCLI: signing its command line tool in, then the vault machines get their sessions on. */
function Onecli({ state, onError }: { state: UiState; onError: (text: string) => void }) {
  const [view, setView] = useState<OnecliView | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [armed, arm] = useArmed(); // two-step confirm for "Disconnect"
  const latest = useRef(0);
  const signIn = state.onecliSignIn;
  const waiting = !!signIn;

  const refresh = useCallback(() => {
    const req = ++latest.current;
    call("get_onecli", undefined).then(
      (v) => req === latest.current && setView(v),
      (e) => req === latest.current && onError(errorText(e)),
    );
  }, [onError]);
  // as Settings opens, and once a sign-in is over
  useEffect(() => {
    if (!waiting) refresh();
  }, [waiting, refresh]);

  const run = (job: Promise<unknown>) => {
    setBusy(true);
    job
      .catch((e) => onError(errorText(e)))
      .finally(() => {
        setBusy(false);
        refresh();
      });
  };

  const account = view?.account;
  const who = account && [account.email ?? account.device, account.organization].filter(Boolean).join(" · ");
  const vaults = view?.vaults ?? [];
  const vault = vaults.find((v) => v.id === picked) ?? (vaults.length === 1 ? vaults[0] : undefined);

  return (
    <div className="setting">
      <span className="caption">onecli</span>
      <span className="setting-name">OneCLI vault</span>
      {state.onecli ? (
        <div className="mcp-buttons">
          <span className="mcp-added">
            <Icon name="check" size={10} />
            <span>Connected · {state.onecli.vaultName}</span>
          </span>
          <button
            className={`btn btn-sm ${armed ? "btn-danger" : "btn-quiet"}`}
            disabled={busy && !waiting}
            onClick={() => arm(() => run(call("disconnect_onecli", undefined)))}
          >
            {armed ? "Click again to disconnect" : "Disconnect…"}
          </button>
        </div>
      ) : null}
      {signIn ? (
        <div className="row-note">
          <Dots />
          <span className="row-note-text">Approve in browser…</span>
          <button className="btn btn-link" onClick={() => call("cancel_onecli_sign_in", undefined).catch((e) => onError(errorText(e)))}>
            Cancel
          </button>
        </div>
      ) : !view ? (
        state.onecli ? null : (
          <span className="caption">
            <Dots /> asking OneCLI
          </span>
        )
      ) : !view.installed ? (
        <code className="setting-value selectable">{ONECLI_INSTALL}</code>
      ) : !account ? (
        <>
          {state.onecli ? (
            <span className="hint is-error">You're signed out of OneCLI. Machines keep their sessions until they run out.</span>
          ) : null}
          <button
            className="btn btn-sm btn-outline"
            disabled={busy}
            aria-busy={busy}
            // connected already (the tool was signed out since): only the sign-in is missing
            onClick={() => run(state.onecli ? call("sign_in_onecli", undefined) : connectOnecli())}
          >
            {busy ? (
              <>
                <Dots /> Opening sign-in…
              </>
            ) : state.onecli ? (
              "Sign in to OneCLI"
            ) : (
              "Connect OneCLI vault"
            )}
          </button>
        </>
      ) : state.onecli ? null : (
        <>
          {who ? <span className="setting-value">{who}</span> : null}
          {vaults.length > 1 ? (
            <div className="pick pick-checklist" role="radiogroup" aria-label="Vault">
              <div className="pick-scroll">
                {vaults.map((v) => (
                  <div
                    key={v.id}
                    role="radio"
                    tabIndex={0}
                    aria-checked={v.id === vault?.id}
                    className={`pick-option${v.id === vault?.id ? " is-active" : ""}`}
                    onClick={() => setPicked(v.id)}
                    onKeyDown={(e) => {
                      if (e.key === " " || e.key === "Enter") {
                        e.preventDefault();
                        setPicked(v.id);
                      }
                    }}
                  >
                    <span className="pick-text">
                      <span className="pick-title">
                        <span className="pick-name" title={v.name}>
                          {v.name}
                        </span>
                        <span className="caption">
                          {v.serviceCount} {v.serviceCount === 1 ? "service" : "services"}
                        </span>
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          {vaults.length ? (
            <button
              className="btn btn-sm btn-outline"
              disabled={busy || !vault}
              aria-busy={busy}
              onClick={() => vault && run(call("connect_onecli", { vault: vault.id }))}
            >
              {busy ? (
                <>
                  <Dots /> Connecting…
                </>
              ) : vault ? (
                `Connect · ${vault.name}`
              ) : (
                "Connect"
              )}
            </button>
          ) : null}
        </>
      )}
      {view?.error ? <span className="hint is-error">{view.error}</span> : null}
      <span className="hint">
        {signIn?.code ? (
          <>
            Check that the page shows <code className="step-code">{signIn.code}</code>
          </>
        ) : view && !view.installed ? (
          "The machine holds a session token, never your key. Install OneCLI with the line above"
        ) : state.onecli ? (
          "Disconnecting ends every machine's session"
        ) : account && !vaults.length ? (
          "Your OneCLI sign-in reaches no vault"
        ) : (
          "The machine holds a session token, never your key"
        )}
      </span>
    </div>
  );
}
