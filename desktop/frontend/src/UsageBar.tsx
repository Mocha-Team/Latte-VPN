import { formatBytes, formatReset, type Usage } from "./lib";

export function UsageBar({ usage, live }: { usage: Usage; live: boolean }) {
  const { usedBytes, limitBytes, resetsAt, blocked } = usage;
  const reset = formatReset(resetsAt);
  const ratio = limitBytes == null ? 0 : limitBytes === 0 ? 1 : Math.min(usedBytes / limitBytes, 1);

  return (
    <div className="bezel-shell">
      <div className="bezel-core px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-mocha-muted">This week</span>
          <span className={`font-mono text-[12px] tabular-nums ${blocked ? "text-mocha-danger" : "text-mocha-primary"}`}>
            {limitBytes == null ? `${formatBytes(usedBytes)} used` : `${formatBytes(usedBytes)} / ${formatBytes(limitBytes)}`}
          </span>
        </div>
        {limitBytes != null && (
          <div
            role="progressbar"
            aria-label="Weekly data used"
            aria-valuemin={0}
            aria-valuemax={limitBytes}
            aria-valuenow={Math.min(usedBytes, limitBytes)}
            className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/5"
          >
            <div
              className={`h-full rounded-full transition-[width] duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] ${blocked ? "bg-mocha-danger" : "bg-mocha-gold"} ${live && !blocked ? "progress-sheen" : ""}`}
              style={{ width: `${ratio * 100}%` }}
            />
          </div>
        )}
        <p className="mt-2 font-mono text-[11px] text-mocha-dim">{limitBytes == null ? "No weekly limit on your plan." : reset && `Resets ${reset}.`}</p>
      </div>
    </div>
  );
}
