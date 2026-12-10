import { useCallback, useEffect, useRef, useState } from "react";
import { SaveSettings, Settings as FetchSettings } from "../wailsjs/go/main/App";
import type { main } from "../wailsjs/go/models";
import { BrowserOpenURL } from "../wailsjs/runtime/runtime";
import { parseError } from "./lib";

const REPOSITORY_URL = "https://github.com/Mocha-Team/Latte-VPN";

type Toggle = "autoStart" | "autoConnect" | "killSwitch";

const TOGGLES: { key: Toggle; label: string; hint: string }[] = [
  { key: "autoStart", label: "Start with Windows", hint: "Opens in the tray when you sign in." },
  { key: "autoConnect", label: "Connect on startup", hint: "Uses your last server or config." },
  { key: "killSwitch", label: "Kill switch", hint: "On full tunnels, blocks traffic outside the VPN, local network included. A failed connection lifts it. Applies next time you connect." },
];

const LABEL = "font-mono text-[10px] uppercase tracking-[0.2em] text-mocha-muted";

export function Settings({ onClose }: { onClose: () => void }) {
  const [settings, setSettings] = useState<main.Settings | null>(null);
  const [dns, setDns] = useState("");
  const [error, setError] = useState("");
  const [dnsError, setDnsError] = useState("");
  const saved = useRef<main.Settings | null>(null);
  const queue = useRef(Promise.resolve(true));

  const load = useCallback(async () => {
    const next = await FetchSettings();
    saved.current = next;
    setSettings(next);
    return next;
  }, []);

  useEffect(() => {
    load()
      .then((next) => setDns(next.dns))
      .catch((err) => setError(parseError(err).message));
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && void close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function save(change: Partial<main.Settings>) {
    const report = change.dns === undefined ? setError : setDnsError;
    setSettings((current) => current && ({ ...current, ...change } as main.Settings));
    queue.current = queue.current.then(async () => {
      if (!saved.current) return false;
      const next = { ...saved.current, ...change } as main.Settings;
      report("");
      try {
        await SaveSettings(next);
        saved.current = next;
        setSettings(next);
        return true;
      } catch (err) {
        report(parseError(err).message);
        await load().catch(() => undefined);
        return false;
      }
    });
    return queue.current;
  }

  async function close() {
    await queue.current;
    if (!saved.current || dns === saved.current.dns || (await save({ dns }))) onClose();
  }

  return (
    <div className="rise-in quiet-scroll fixed inset-x-0 bottom-0 top-9 z-30 flex flex-col gap-5 bg-mocha-bg px-5 py-5">
      <div className="flex items-center justify-between">
        <h1 className="text-[22px] font-semibold tracking-tight">Settings</h1>
        <button type="button" onClick={() => void close()} className="link">
          Done
        </button>
      </div>

      {(dnsError || error) && (
        <p role="alert" className="welcome-error font-mono text-[11px] text-red-200">
          {dnsError || error}
        </p>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save({ dns });
        }}
      >
        <label htmlFor="custom-dns" className={`mb-1.5 block ${LABEL}`}>
          Custom DNS
        </label>
        <input
          id="custom-dns"
          value={dns}
          onChange={(e) => setDns(e.target.value)}
          onBlur={() => dns !== saved.current?.dns && void save({ dns })}
          disabled={!settings}
          placeholder="Automatic"
          autoComplete="off"
          spellCheck={false}
          className="field w-full rounded-2xl px-4 py-2.5 font-mono text-sm"
        />
        <p className="mt-1.5 px-1 text-[12px] text-mocha-muted">IP addresses, separated by commas. Servers the tunnel does not route are ignored. Applies next time you connect.</p>
      </form>

      <ul className="flex flex-col gap-1.5">
        {TOGGLES.map(({ key, label, hint }) => {
          const on = settings?.[key] ?? false;
          return (
            <li key={key}>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                disabled={!settings}
                onClick={() => void save({ [key]: !on })}
                className="glass-button flex w-full items-center justify-between gap-4 rounded-2xl border border-mocha-border bg-mocha-surface px-4 py-3 text-left"
              >
                <span className="min-w-0">
                  <span className="block text-sm text-mocha-primary">{label}</span>
                  <span className="mt-0.5 block text-[12px] text-mocha-muted">{hint}</span>
                </span>
                <span aria-hidden="true" className={`flex h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors duration-300 ${on ? "bg-mocha-gold" : "bg-white/10"}`}>
                  <span className={`h-4 w-4 rounded-full bg-mocha-primary transition-transform duration-300 ${on ? "translate-x-4" : ""}`} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-auto flex flex-col items-center gap-2 pt-2">
        <button type="button" onClick={() => BrowserOpenURL(REPOSITORY_URL)} className="glass-button btn-ghost w-full rounded-full py-2.5 text-sm">
          GitHub
        </button>
        <p className="font-mono text-[11px] text-mocha-dim">{settings ? `Version ${settings.version}` : " "}</p>
      </div>
    </div>
  );
}
