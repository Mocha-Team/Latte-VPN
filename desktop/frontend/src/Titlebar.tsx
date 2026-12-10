import { WindowMinimise } from "../wailsjs/runtime/runtime";
import { CloseWindow } from "../wailsjs/go/main/App";
import { CoffeeMark } from "./components/icons";

export function Titlebar({ onSignOut, onSettings }: { onSignOut?: () => void; onSettings?: () => void }) {
  return (
    <div className="titlebar-drag fixed inset-x-0 top-0 z-40 flex h-9 select-none items-center justify-between border-b border-mocha-border bg-mocha-surface px-2.5">
      <div className="flex items-center gap-1.5 text-mocha-gold">
        <CoffeeMark className="h-3.5 w-3.5" />
        <span className="text-[11px] font-semibold tracking-wide text-mocha-primary">Latte VPN</span>
      </div>
      <div className="titlebar-no-drag flex items-center gap-0.5">
        {onSignOut && (
          <button onClick={onSignOut} aria-label="Sign out" title="Sign out" className="win-btn flex h-7 w-9 items-center justify-center rounded-md text-mocha-muted">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3" />
              <path d="M16 8l4 4-4 4M20 12H9" />
            </svg>
          </button>
        )}
        {onSettings && (
          <button onClick={onSettings} aria-label="Settings" title="Settings" className="win-btn flex h-7 w-9 items-center justify-center rounded-md text-mocha-muted">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
              <circle cx="16" cy="7" r="2" />
              <circle cx="10" cy="17" r="2" />
            </svg>
          </button>
        )}
        <button onClick={() => WindowMinimise()} aria-label="Minimize" className="win-btn flex h-7 w-9 items-center justify-center rounded-md text-mocha-muted">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M5 12h14" />
          </svg>
        </button>
        <button onClick={() => void CloseWindow()} aria-label="Close" className="win-btn win-btn-close flex h-7 w-9 items-center justify-center rounded-md text-mocha-muted">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </div>
  );
}
