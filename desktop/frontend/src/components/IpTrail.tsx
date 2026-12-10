function IpText({ ip, gold }: { ip: string | null; gold: boolean }) {
  return (
    <span key={ip ?? "none"} className={`rise-in font-mono text-[11px] tabular-nums ${gold ? "text-mocha-goldbright" : "text-mocha-muted"}`}>
      {ip ?? "..."}
    </span>
  );
}

export function IpTrail({ origin, exit }: { origin: string | null; exit: string | null }) {
  return (
    <div
      aria-label={`Your address ${origin ?? "unknown"}, visible as ${exit ?? "unknown"}`}
      className="mt-1.5 flex h-4 items-center gap-3"
    >
      <IpText ip={origin} gold={false} />
      <span className="relative h-px w-12 overflow-hidden">
        <span className="ip-line absolute inset-0 origin-left bg-mocha-gold/60" />
        <span className="ip-packet absolute -top-px h-[3px] w-[3px] rounded-full bg-mocha-goldbright" />
      </span>
      <IpText ip={exit} gold />
    </div>
  );
}
