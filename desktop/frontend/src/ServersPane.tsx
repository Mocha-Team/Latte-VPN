import { useState, type FormEvent, type ReactNode } from "react";
import { countryName } from "./components/countries";
import { Flag } from "./components/icons";
import { Row } from "./components/Row";
import { UsageBar } from "./UsageBar";
import type { Vpn } from "./Home";
import { groupByCountry, parseError, type Location } from "./lib";

const signInMessages: Record<string, string> = {
  unauthorized: "That key was not accepted. Use a VPN app key.",
  vpn_disabled: "The VPN is turned off right now.",
  network: "Could not reach mocha.",
};

function SignIn({ onSignIn }: { onSignIn: (apiKey: string) => Promise<void> }) {
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !apiKey.trim()) return;
    setBusy(true);
    setError("");
    try {
      await onSignIn(apiKey.trim());
    } catch (err) {
      const { code, message } = parseError(err);
      setError(signInMessages[code] ?? message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 px-2 pt-1">
      <p className="text-[13px] leading-relaxed text-mocha-secondary">Latte servers use your mocha account. Create a VPN app key at mocha.my/api-keys and paste it here.</p>
      <label htmlFor="api-key" className="sr-only">
        API key
      </label>
      <input
        id="api-key"
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        type="password"
        placeholder="mocha_..."
        autoComplete="off"
        spellCheck={false}
        aria-invalid={error !== ""}
        className="field w-full rounded-2xl px-4 py-3 font-mono text-sm"
      />
      {error && (
        <p role="alert" className="welcome-error font-mono text-[11px] text-red-200">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || !apiKey.trim()} className="glass-button btn-gold rounded-full py-2.5 text-sm font-semibold disabled:opacity-40">
        {busy ? "Signing in" : "Sign in"}
      </button>
    </form>
  );
}

type RowExtras = { title?: string; detail?: string; trailing?: ReactNode };

function CountryGroup({ servers, preferredIds, renderRow }: { servers: Location[]; preferredIds: string[]; renderRow: (location: Location, extras?: RowExtras) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const preferred = preferredIds.map((id) => servers.find((server) => server.id === id)).find(Boolean);
  const shown = preferred ?? servers.find((server) => server.online) ?? servers[0];
  const country = countryName(shown.countryCode);
  const count = `${servers.length} ${servers.length === 1 ? "server" : "servers"}`;

  const toggle = (
    <button
      type="button"
      onClick={() => setOpen(!open)}
      aria-expanded={open}
      aria-label={`${open ? "Hide" : "Show"} ${country} servers`}
      className="mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-mocha-muted outline-none transition-colors duration-300 hover:bg-white/5 hover:text-mocha-primary focus-visible:ring-2 focus-visible:ring-mocha-gold/40"
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" className={`h-4 w-4 transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] ${open ? "rotate-180" : ""}`}>
        <path d="M5 7.5 10 12.5 15 7.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );

  return (
    <>
      {renderRow(shown, { title: country, detail: preferred?.name ?? count, trailing: toggle })}
      <div className={`grid transition-[grid-template-rows,opacity,visibility] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none ${open ? "visible grid-rows-[1fr] opacity-100" : "invisible grid-rows-[0fr] opacity-0"}`}>
        <ul className="min-h-0 overflow-hidden">
          {servers.map((server) => (
            <li key={server.id} className="pl-5 pt-1">
              {renderRow(server)}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

export function ServersPane({ vpn }: { vpn: Vpn }) {
  const { status, locations, selectedId, usage } = vpn;

  if (!status?.signedIn) return <SignIn onSignIn={vpn.signIn} />;

  const activeId = status.connected && status.kind === "account" ? status.locationId : "";

  const renderRow = (location: Location, index: number, extras?: RowExtras) => (
    <Row
      index={index}
      selected={location.id === selectedId}
      active={location.id === activeId}
      disabled={!location.online}
      onSelect={() => vpn.setSelectedId(location.id)}
      lead={
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5">
          <Flag code={location.countryCode} />
        </span>
      }
      title={extras?.title ?? location.name}
      detail={location.online ? extras?.detail : "Offline"}
      trailing={extras?.trailing}
    />
  );

  return (
    <div className="flex min-h-full flex-col gap-3">
      <ul className="flex flex-col gap-1">
        {locations.length === 0 && <li className="px-3 py-6 text-center font-mono text-[11px] text-mocha-muted">No servers available.</li>}
        {groupByCountry(locations).map((servers, i) => (
          <li key={servers[0].countryCode}>
            <CountryGroup servers={servers} preferredIds={[selectedId, activeId]} renderRow={(location, extras) => renderRow(location, i, extras)} />
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-col gap-3 px-2 pb-1">
        {usage && <UsageBar usage={usage} live={status.connected && status.kind === "account"} />}
      </div>
    </div>
  );
}
