import type { UpdateInfo } from "../lib";

interface Props {
  info: UpdateInfo;
  connected: boolean;
  busy: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
}

export function UpdateBanner({ info, connected, busy, onUpdate, onDismiss }: Props) {
  return (
    <div className="notice-in rounded-2xl border border-mocha-gold/20 bg-mocha-gold/[0.06] px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] text-mocha-primary">
          Version <span className="font-mono text-mocha-goldbright">{info.version}</span> is ready
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={onDismiss} disabled={busy} className="link disabled:opacity-50">
            Later
          </button>
          <button type="button" onClick={onUpdate} disabled={busy} className="glass-button btn-gold rounded-full px-3.5 py-1 text-[12px] font-semibold disabled:opacity-50">
            {busy ? "Updating" : "Update"}
          </button>
        </span>
      </div>
      {connected && <p className="mt-1 font-mono text-[11px] text-mocha-muted">The VPN disconnects while it updates.</p>}
    </div>
  );
}
