import { useEffect, useRef, useState } from "react";
import { ServersPane } from "./ServersPane";
import { ConfigsPane } from "./ConfigsPane";
import { UpdateBanner } from "./components/UpdateBanner";
import { Flag } from "./components/icons";
import { OrbGlobe, type OrbMode } from "./components/OrbGlobe";
import { IpTrail } from "./components/IpTrail";
import { GlobePin } from "./components/GlobePin";
import { countryCenter } from "./components/countries";
import type { useVpn } from "./hooks";
import { formatReset } from "./lib";

export type Vpn = ReturnType<typeof useVpn>;

type Tab = "servers" | "configs";

const TABS: { id: Tab; label: string }[] = [
  { id: "servers", label: "Servers" },
  { id: "configs", label: "My configs" },
];

function CapBanner({ vpn }: { vpn: Vpn }) {
  const { usage, blocked } = vpn;
  if (!usage?.blocked) return null;
  const stopped = blocked?.disconnected === false ? " Could not stop the VPN automatically, disconnect it manually." : blocked ? " The VPN was turned off." : "";
  const reset = formatReset(usage.resetsAt);
  return (
    <div role="alert" className="notice-in rounded-2xl border border-mocha-danger/25 bg-mocha-danger/[0.07] px-4 py-3 text-[13px] text-red-200">
      Weekly data limit reached.{stopped}
      {reset && ` Resets ${reset}.`}
    </div>
  );
}

function HelperPrompt({ vpn }: { vpn: Vpn }) {
  const { helper, status, installHelper, helperOutdated } = vpn;
  const installing = helper?.state === "installing";
  const error = helper?.state === "error" ? helper.message : status?.helperError;
  return (
    <div className="notice-in flex items-center gap-3 rounded-2xl border border-mocha-gold/20 bg-mocha-gold/[0.06] px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-mocha-primary">{helperOutdated ? "Update the Latte VPN service" : "Allow Latte VPN to manage the network"}</p>
        <p role="status" className="mt-0.5 font-mono text-[11px] text-mocha-muted">
          {installing ? (helperOutdated ? "Updating..." : "Installing...") : error || (helperOutdated ? "It has to match this app version." : "You only need to do this once.")}
        </p>
      </div>
      <button type="button" onClick={() => void installHelper()} disabled={installing} className="glass-button btn-gold shrink-0 rounded-full px-4 py-1.5 text-[12px] font-semibold disabled:opacity-50">
        {installing ? (helperOutdated ? "Updating" : "Installing") : error ? "Try again" : helperOutdated ? "Update" : "Install"}
      </button>
    </div>
  );
}

type OrbPin = { countryCode: string; city: string; ping: number | null };

function Orb({ mode, label, disabled, onClick, pin }: { mode: OrbMode; label: string; disabled: boolean; onClick: () => void; pin: OrbPin | null }) {
  const pinRef = useRef<HTMLDivElement>(null);
  const target = pin ? countryCenter(pin.countryCode) : null;
  const [pulse, setPulse] = useState<{ id: number; kind: "on" | "off" } | null>(null);
  const previous = useRef(mode);

  useEffect(() => {
    const was = previous.current;
    previous.current = mode;
    if (mode === "connected" && was !== "connected") setPulse({ id: Date.now(), kind: "on" });
    if (mode === "idle" && (was === "connected" || was === "disconnecting")) setPulse({ id: Date.now(), kind: "off" });
  }, [mode]);

  const connected = mode === "connected";
  const busy = mode === "connecting" || mode === "disconnecting";

  return (
    <div className="relative flex h-32 w-32 items-center justify-center">
      <div className={`pointer-events-none absolute inset-[-30%] rounded-full blur-2xl transition-opacity duration-700 ${connected ? "orb-breathe bg-mocha-gold/25 opacity-100" : "bg-mocha-gold/10 opacity-0"}`} />
      {connected && (
        <>
          <span className="orb-ring pointer-events-none absolute inset-0 rounded-full border border-mocha-gold/50" />
          <span className="orb-ring pointer-events-none absolute inset-0 rounded-full border border-mocha-gold/50" style={{ animationDelay: "1.3s" }} />
        </>
      )}
      {pulse && (
        <span
          key={pulse.id}
          onAnimationEnd={() => setPulse(null)}
          className={`pointer-events-none absolute inset-0 rounded-full border-2 ${pulse.kind === "on" ? "orb-burst border-mocha-goldbright" : "orb-implode border-mocha-secondary/60"}`}
        />
      )}
      {busy && (
        <svg className={`orb-spin pointer-events-none absolute inset-[-7px] ${mode === "disconnecting" ? "[animation-direction:reverse]" : ""}`} viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="48.5" fill="none" stroke="var(--accent-gold)" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="70 235" />
        </svg>
      )}
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        className={`glass-button group relative h-full w-full overflow-hidden rounded-full border transition-[border-color,box-shadow,opacity] duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] disabled:cursor-default ${
          connected
            ? "border-mocha-goldbright/60 bg-[radial-gradient(circle_at_35%_30%,#2a2116,#120e0a_70%)] shadow-[0_0_40px_rgba(201,168,108,0.35),inset_0_0_30px_rgba(201,168,108,0.18)]"
            : "border-mocha-bordervisible bg-mocha-surface shadow-[inset_0_1px_1px_rgba(255,255,255,0.08)] hover:border-mocha-gold/40 disabled:opacity-60 disabled:hover:border-mocha-bordervisible"
        } ${pulse?.kind === "on" ? "orb-pop" : pulse?.kind === "off" ? "orb-settle" : ""}`}
      >
        <span className="absolute inset-0 transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:scale-[1.06] group-disabled:scale-100">
          <OrbGlobe mode={mode} target={target} pinRef={pinRef} />
        </span>
      </button>
      {pin && target && <GlobePin pinRef={pinRef} countryCode={pin.countryCode} city={pin.city} ping={pin.ping} onClick={onClick} />}
    </div>
  );
}

export function Home({ vpn }: { vpn: Vpn }) {
  const { status, pending, usage, locations, profiles, selectedId, selectedProfileId, needsHelper } = vpn;
  const [tab, setTab] = useState<Tab>("servers");

  const connected = status?.connected ?? false;
  const connecting = pending === "connecting" || pending === "switching" || (status?.connecting ?? false);
  const busy = connecting || pending === "disconnecting";

  const activeProfile = status?.kind === "profile";
  const activeName = activeProfile ? profiles.find((p) => p.id === status?.profileId)?.name : locations.find((l) => l.id === status?.locationId)?.name;

  const targetId = tab === "servers" ? selectedId : selectedProfileId;
  const targetName = tab === "servers" ? locations.find((l) => l.id === selectedId)?.name : profiles.find((p) => p.id === selectedProfileId)?.name;
  const targetIsActive = connected && targetId !== "" && (tab === "configs") === activeProfile && targetId === (activeProfile ? status?.profileId : status?.locationId);
  const capped = tab === "servers" && (usage?.blocked ?? false);

  function connectTarget() {
    if (tab === "servers") void vpn.connect(selectedId);
    else void vpn.connectProfile(selectedProfileId);
  }

  let action: { label: string; run: () => void; disabled: boolean };
  if (busy) action = { label: pending === "disconnecting" ? "Disconnecting" : "Connecting", run: () => undefined, disabled: true };
  else if (connected && (targetIsActive || !targetId)) action = { label: "Disconnect", run: () => void vpn.disconnect(), disabled: false };
  else if (connected) action = { label: `Switch to ${targetName ?? "selection"}`, run: connectTarget, disabled: needsHelper || capped };
  else if (!targetId) action = { label: tab === "servers" ? "Choose a server" : "Choose a config", run: () => undefined, disabled: true };
  else action = { label: `Connect to ${targetName ?? "selection"}`, run: connectTarget, disabled: needsHelper || capped };

  const mode: OrbMode = busy ? (pending === "disconnecting" ? "disconnecting" : "connecting") : connected ? "connected" : "idle";
  const activeCountry = activeProfile ? undefined : locations.find((l) => l.id === status?.locationId)?.countryCode;
  const pendingName = targetName ?? activeName;

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-col gap-2.5 px-5 pt-4">
        {vpn.update && <UpdateBanner info={vpn.update} connected={connected} busy={vpn.updating} onUpdate={() => void vpn.applyUpdate()} onDismiss={vpn.dismissUpdate} />}
        <CapBanner vpn={vpn} />
        {needsHelper && <HelperPrompt vpn={vpn} />}
      </div>

      <div className="flex shrink-0 flex-col items-center px-5 pb-4 pt-5">
        <Orb mode={mode} label={action.label} disabled={action.disabled} onClick={action.run} pin={connected && activeCountry && activeName ? { countryCode: activeCountry, city: activeName, ping: vpn.pingMs } : null} />
        <div key={mode + (activeName ?? "")} className="rise-in mt-6 flex flex-col items-center text-center">
          <h1 role="status" className="flex max-w-[360px] items-center gap-2 truncate text-[22px] font-semibold tracking-tight text-mocha-primary">
            {mode === "connected" ? (
              <>
                Connected via
                {activeCountry && <Flag code={activeCountry} className="h-5 w-5" />}
                <span className="truncate font-serif italic text-mocha-goldbright">{activeName ?? "your tunnel"}</span>
              </>
            ) : mode === "connecting" ? (
              <>
                Connecting{pendingName && " to"}
                {pendingName && <span className="truncate font-serif italic text-mocha-goldbright">{pendingName}</span>}
              </>
            ) : mode === "disconnecting" ? (
              "Disconnecting"
            ) : (
              "Pick a place to appear from"
            )}
          </h1>
        </div>
        {connected && !busy && (vpn.originIp || vpn.exitIp) ? (
          <IpTrail origin={vpn.originIp} exit={vpn.exitIp} />
        ) : (
          <p className="mt-1.5 h-4 max-w-[340px] truncate font-mono text-[11px] text-mocha-dim">{busy || action.disabled ? "" : action.label}</p>
        )}
        {connected && !busy && targetId && !targetIsActive && (
          <button type="button" onClick={() => void vpn.disconnect()} className="link mt-1">
            Disconnect instead
          </button>
        )}
      </div>

      <div className="shrink-0 px-5">
        <div role="tablist" className="relative grid grid-cols-2 rounded-full border border-mocha-border bg-mocha-surface p-1">
          <span
            aria-hidden="true"
            className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full border border-mocha-gold/20 bg-mocha-gold/10 transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]"
            style={{ transform: tab === "configs" ? "translateX(100%)" : "translateX(0)" }}
          />
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`relative rounded-full py-1.5 text-[13px] transition-colors duration-300 ${tab === id ? "font-medium text-mocha-goldbright" : "text-mocha-muted hover:text-mocha-primary"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div key={tab} className="tab-panel-in quiet-scroll min-h-0 flex-1 px-3 py-3">
        {tab === "servers" ? <ServersPane vpn={vpn} /> : <ConfigsPane vpn={vpn} />}
      </div>
    </div>
  );
}
