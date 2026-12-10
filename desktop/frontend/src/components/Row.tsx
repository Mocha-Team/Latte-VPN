import type { ReactNode } from "react";

interface RowProps {
  index: number;
  selected: boolean;
  active: boolean;
  disabled?: boolean;
  onSelect: () => void;
  lead?: ReactNode;
  title: string;
  detail?: ReactNode;
  trailing?: ReactNode;
}

function Radio({ selected }: { selected: boolean }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-[18px] w-[18px] shrink-0">
      <circle cx="10" cy="10" r="8.75" fill="none" strokeWidth="1.5" className={`transition-colors duration-300 ${selected ? "stroke-mocha-gold" : "stroke-mocha-bordervisible"}`} />
      <circle
        cx="10"
        cy="10"
        r="4.75"
        className="fill-mocha-gold transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
        style={{ transformBox: "fill-box", transformOrigin: "center", transform: `scale(${selected ? 1 : 0})` }}
      />
    </svg>
  );
}

export function Row({ index, selected, active, disabled, onSelect, lead, title, detail, trailing }: RowProps) {
  const tone = active
    ? "border-mocha-success/30 bg-[radial-gradient(120%_140%_at_0%_50%,rgba(138,191,138,0.12),rgba(138,191,138,0.02)_60%,transparent)] shadow-[0_0_24px_rgba(138,191,138,0.08)]"
    : selected
      ? "border-mocha-gold/30 bg-[linear-gradient(90deg,rgba(201,168,108,0.10),rgba(201,168,108,0.03))] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
      : "border-white/[0.04] bg-white/[0.015] hover:border-white/10 hover:bg-white/[0.035]";

  return (
    <div
      style={{ animationDelay: `${Math.min(index, 10) * 40}ms` }}
      className={`row-in group relative flex items-center overflow-hidden rounded-2xl border transition-[border-color,background-color,box-shadow] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] ${tone}`}
    >
      {active && <span aria-hidden="true" className="absolute inset-y-3 left-0 w-[3px] rounded-r-full bg-mocha-success shadow-[0_0_12px_rgba(138,191,138,0.8)]" />}
      <button
        type="button"
        onClick={onSelect}
        disabled={disabled}
        aria-pressed={selected}
        aria-label={`${title}${active ? ", connected" : ""}`}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-3 pl-3.5 pr-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-mocha-gold/40 disabled:cursor-default disabled:opacity-40"
      >
        <Radio selected={selected} />
        {lead}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-mocha-primary">{title}</span>
          {detail && <span className="mt-0.5 block truncate font-mono text-[11px] text-mocha-muted">{detail}</span>}
        </span>
      </button>
      {trailing}
    </div>
  );
}
