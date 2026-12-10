import { useState, type RefObject } from "react";
import { Flag } from "./icons";
import { countryName } from "./countries";

export function GlobePin({ pinRef, countryCode, city, ping, onClick }: { pinRef: RefObject<HTMLDivElement | null>; countryCode: string; city: string; ping: number | null; onClick: () => void }) {
  const [shown, setShown] = useState(false);
  const country = countryName(countryCode);
  const latency = ping === null ? "..." : `${ping} ms`;

  return (
    <div ref={pinRef} className="absolute left-1/2 top-1/2 z-10 h-0 w-0 opacity-0 transition-opacity duration-500" style={{ visibility: "hidden" }}>
      <button
        type="button"
        onClick={onClick}
        onMouseEnter={() => setShown(true)}
        onMouseLeave={() => setShown(false)}
        onFocus={() => setShown(true)}
        onBlur={() => setShown(false)}
        aria-label={`${country}, ${city}, ${latency}`}
        className="absolute -left-4 -top-4 flex h-8 w-8 items-center justify-center rounded-full outline-none"
      >
        <span className="pin-pulse absolute h-2 w-2 rounded-full bg-mocha-success/60" />
        <span className="relative h-2 w-2 rounded-full bg-mocha-success shadow-[0_0_10px_rgba(138,191,138,0.95)]" />
      </button>
      <div
        role="status"
        className={`pointer-events-none absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-2.5 whitespace-nowrap rounded-xl border border-mocha-bordervisible bg-mocha-surface/95 px-3 py-2 shadow-[0_8px_28px_rgba(0,0,0,0.55)] transition-[opacity,transform,filter] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
          shown ? "translate-y-0 opacity-100 blur-0" : "translate-y-1.5 opacity-0 blur-sm"
        }`}
      >
        <Flag code={countryCode} className="h-5 w-5" />
        <span className="flex flex-col leading-tight">
          <span className="text-[12px] font-medium text-mocha-primary">{country}</span>
          <span className="font-mono text-[10px] text-mocha-muted">{city}</span>
        </span>
        <span className="ml-1 font-mono text-[11px] tabular-nums text-mocha-success">{latency}</span>
      </div>
    </div>
  );
}
