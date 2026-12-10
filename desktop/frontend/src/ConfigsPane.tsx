import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Row } from "./components/Row";
import { ConfigGlyph } from "./components/icons";
import type { Vpn } from "./Home";
import { parseError } from "./lib";

function nameFromFile(file: string): string {
  return file.replace(/\.(conf|txt)$/i, "");
}

function ImportForm({ onImport, onCancel }: { onImport: (name: string, text: string) => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  async function pickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setText(await file.text());
    setName((current) => current || nameFromFile(file.name));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setError("");
    try {
      await onImport(name.trim(), text);
    } catch (err) {
      setError(parseError(err).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rise-in flex flex-col gap-3 px-2 pt-1">
      <div>
        <label htmlFor="profile-name" className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.2em] text-mocha-muted">
          Name
        </label>
        <input id="profile-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional" autoComplete="off" className="field w-full rounded-2xl px-4 py-2.5 text-sm" />
      </div>
      <div>
        <div className="mb-1.5 flex items-baseline justify-between">
          <label htmlFor="profile-text" className="font-mono text-[10px] uppercase tracking-[0.2em] text-mocha-muted">
            WireGuard config
          </label>
          <button type="button" onClick={() => fileInput.current?.click()} className="link">
            Choose file
          </button>
          <input ref={fileInput} type="file" accept=".conf,.txt,text/plain" onChange={pickFile} className="hidden" tabIndex={-1} />
        </div>
        <textarea
          id="profile-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={9}
          spellCheck={false}
          placeholder={"[Interface]\nPrivateKey = ...\nAddress = ...\n\n[Peer]\nPublicKey = ...\nEndpoint = ...\nAllowedIPs = 0.0.0.0/0"}
          aria-invalid={error !== ""}
          className="field w-full resize-none rounded-2xl px-4 py-3 font-mono text-xs leading-relaxed"
        />
      </div>
      {error && (
        <p role="alert" className="welcome-error font-mono text-[11px] text-red-200">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="glass-button btn-ghost flex-1 rounded-full py-2.5 text-sm">
          Cancel
        </button>
        <button type="submit" disabled={busy || !text.trim()} className="glass-button btn-gold flex-1 rounded-full py-2.5 text-sm font-semibold disabled:opacity-40">
          {busy ? "Importing" : "Import"}
        </button>
      </div>
    </form>
  );
}

function Endpoint({ value }: { value: string }) {
  const split = value.lastIndexOf(":");
  if (split <= 0) return <>{value}</>;
  return (
    <>
      {value.slice(0, split)}
      <span className="text-mocha-dim">{value.slice(split)}</span>
    </>
  );
}

export function ConfigsPane({ vpn }: { vpn: Vpn }) {
  const { status, profiles, selectedProfileId } = vpn;
  const [importing, setImporting] = useState(false);
  const [confirmId, setConfirmId] = useState("");

  if (importing) {
    return (
      <ImportForm
        onImport={async (name, text) => {
          await vpn.importProfile(name, text);
          setImporting(false);
        }}
        onCancel={() => setImporting(false)}
      />
    );
  }

  return (
    <div className="flex min-h-full flex-col gap-3">
      <ul className="flex flex-col gap-1.5">
        {profiles.length === 0 && <li className="px-4 py-6 text-center text-[13px] leading-relaxed text-mocha-muted">Import a WireGuard config from any provider or your own server. It never leaves this device.</li>}
        {profiles.map((profile, i) => (
          <li key={profile.id}>
            {confirmId === profile.id ? (
              <div className="notice-in flex items-center justify-between rounded-2xl border border-mocha-danger/20 bg-mocha-danger/[0.06] px-4 py-3 text-sm">
                <span className="truncate">Remove {profile.name}?</span>
                <span className="flex shrink-0 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmId("");
                      void vpn.deleteProfile(profile.id);
                    }}
                    className="font-mono text-[11px] text-mocha-danger underline-offset-4 hover:underline"
                  >
                    Remove
                  </button>
                  <button type="button" onClick={() => setConfirmId("")} className="link">
                    Keep
                  </button>
                </span>
              </div>
            ) : (
              <Row
                index={i}
                selected={profile.id === selectedProfileId}
                active={status?.connected === true && status.kind === "profile" && status.profileId === profile.id}
                onSelect={() => vpn.setSelectedProfileId(profile.id)}
                lead={<ConfigGlyph active={status?.connected === true && status.kind === "profile" && status.profileId === profile.id} />}
                title={profile.name}
                detail={<Endpoint value={profile.endpoint} />}
                trailing={
                  <button
                    type="button"
                    onClick={() => setConfirmId(profile.id)}
                    aria-label={`Remove ${profile.name}`}
                    title="Remove"
                    className="mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-mocha-muted opacity-0 transition-[opacity,background-color,color] duration-300 hover:bg-mocha-danger/10 hover:text-mocha-danger focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                    </svg>
                  </button>
                }
              />
            )}
          </li>
        ))}
      </ul>
      <div className="mt-auto px-2 pb-1">
        <button type="button" onClick={() => setImporting(true)} className="glass-button btn-ghost w-full rounded-full py-2.5 text-sm">
          Import config
        </button>
      </div>
    </div>
  );
}
