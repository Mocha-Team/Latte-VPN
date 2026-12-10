import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { BrowserOpenURL } from "../../wailsjs/runtime/runtime";
import { WelcomeGlobe } from "./NetworkGlobe";
import { ShieldIcon, StepArrow } from "./icons";
import type { Vpn } from "../Home";
import { parseError } from "../lib";

const signInMessages: Record<string, string> = {
  unauthorized: "That key was not accepted. Use a VPN app key.",
  vpn_disabled: "The VPN is turned off right now.",
  network: "Could not reach mocha.",
};

const STEP_NAMES = ["start", "access", "network"];

export function Welcome({ vpn, onDone }: { vpn: Vpn; onDone: () => void }) {
  const signedIn = vpn.status?.signedIn ?? false;
  const [step, setStep] = useState(signedIn ? 2 : 0);
  const [dir, setDir] = useState(1);
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const total = STEP_NAMES.length;

  const installing = vpn.helper?.state === "installing";
  const helperError = vpn.helper?.state === "error" ? vpn.helper.message : vpn.status?.helperError;
  const keyValid = apiKey.trim().startsWith("mocha_") && apiKey.trim().length > 8;

  const go = useCallback((next: number) => {
    setDir(next > step ? 1 : -1);
    setError("");
    setStep(Math.min(total - 1, Math.max(0, next)));
  }, [step, total]);

  useEffect(() => {
    if (step !== 1) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 420);
    return () => clearTimeout(timer);
  }, [step]);

  useEffect(() => {
    if (step === 2 && signedIn && !vpn.needsHelper) onDone();
  }, [step, signedIn, vpn.needsHelper, onDone]);

  async function signIn() {
    if (busy || !keyValid) return;
    setBusy(true);
    setError("");
    try {
      await vpn.signIn(apiKey.trim());
      go(2);
    } catch (err) {
      const { code, message } = parseError(err);
      setError(signInMessages[code] ?? message);
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (step === 0) go(1);
    else if (step === 1) void signIn();
    else if (!installing) void vpn.installHelper();
  }

  const primaryLabel = step === 0 ? "Begin setup" : step === 1 ? (busy ? "Signing in" : "Sign in") : installing ? "Installing" : helperError ? "Try again" : vpn.helperOutdated ? "Update service" : "Install service";
  const primaryDisabled = (step === 1 && (!keyValid || busy)) || (step === 2 && installing);

  return (
    <div className="quiet-scroll flex h-full w-full flex-col px-6 pb-6 pt-4">
      <div className="relative mx-auto w-full max-w-[200px] shrink-0">
        <div
          className="transition-all duration-700 ease-[cubic-bezier(0.32,0.72,0,1)]"
          style={{ transform: `scale(${step === 0 ? 1 : 0.84})`, opacity: step === 0 ? 1 : 0.8 }}
        >
          <WelcomeGlobe />
        </div>
        <div className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[70%] w-[70%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-mocha-gold/10 blur-[80px]" />
      </div>

      <div className="mb-4 mt-2 flex items-center justify-between">
        <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-mocha-muted">
          {String(step + 1).padStart(2, "0")} / {String(total).padStart(2, "0")}
        </span>
        <div className="flex items-center gap-1.5">
          {STEP_NAMES.map((name, i) => (
            <button
              key={name}
              type="button"
              onClick={() => i < 2 && !signedIn && go(i)}
              aria-label={`Go to step ${i + 1}`}
              className={`h-1.5 rounded-full transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] ${i === step ? "w-7 bg-mocha-gold" : i < step ? "w-3 bg-mocha-gold/60 hover:bg-mocha-gold" : "w-3 bg-white/10"}`}
            />
          ))}
        </div>
      </div>

      <div className="mb-5 h-1 shrink-0 overflow-hidden rounded-full bg-white/5">
        <div className="h-full rounded-full bg-mocha-gold transition-all duration-700 ease-[cubic-bezier(0.32,0.72,0,1)]" style={{ width: `${((step + 1) / total) * 100}%` }} />
      </div>

      <form onSubmit={submit} className="flex flex-1 flex-col">
        <div key={step} className={`welcome-step ${dir >= 0 ? "welcome-from-right" : "welcome-from-left"} flex-1`}>
          {step === 0 && (
            <div>
              <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-mocha-muted">Latte VPN</span>
              <h1 className="mt-3 font-ui text-[32px] font-semibold leading-[1.05] tracking-tight text-mocha-primary">
                Private tunnels,
                <br />
                <span className="font-serif italic text-mocha-goldbright">brewed</span> for desktop.
              </h1>
              <p className="mt-3 text-[13px] leading-relaxed text-mocha-secondary">
                One key connects this app to the mocha network. Pick a location and your traffic leaves from there.
              </p>
            </div>
          )}

          {step === 1 && (
            <div>
              <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-mocha-muted">Step 01, access</span>
              <h2 className="mt-3 font-ui text-[26px] font-semibold leading-[1.1] tracking-tight text-mocha-primary">
                What is your <span className="font-serif italic text-mocha-goldbright">API key</span>?
              </h2>
              <label className="mt-5 block">
                <span className="mb-2 block font-mono text-[10px] uppercase tracking-[0.2em] text-mocha-muted">API key</span>
                <div className="relative">
                  <input
                    ref={inputRef}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="mocha_..."
                    type={showKey ? "text" : "password"}
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={error !== ""}
                    className="field w-full rounded-2xl py-3 pl-4 pr-16 font-mono text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full px-3 py-1.5 font-mono text-[11px] text-mocha-muted transition-colors duration-300 hover:text-mocha-primary"
                  >
                    {showKey ? "Hide" : "Show"}
                  </button>
                </div>
              </label>
              <div className="mt-3 min-h-[40px]">
                {(error || (!keyValid && apiKey.length > 0)) && (
                  <div role="alert" className="welcome-error rounded-2xl border border-red-400/20 bg-red-400/5 px-4 py-2.5 font-mono text-[11px] text-red-200">
                    {error || "Key must start with mocha_"}
                  </div>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-mocha-muted">
                <span>No key yet?</span>
                <button
                  type="button"
                  onClick={() => BrowserOpenURL("https://mocha.my/api-keys")}
                  className="text-mocha-goldbright underline decoration-mocha-gold/40 underline-offset-4 transition-colors duration-300 hover:text-mocha-gold"
                >
                  Create a VPN app key at mocha.my/api-keys
                </button>
              </div>
              <button type="button" onClick={onDone} className="link mt-2">
                Skip, I only use my own WireGuard configs
              </button>
            </div>
          )}

          {step === 2 && (
            <div>
              <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-mocha-muted">Step 02, network</span>
              <h2 className="mt-3 font-ui text-[26px] font-semibold leading-[1.1] tracking-tight text-mocha-primary">
                Let Latte <span className="font-serif italic text-mocha-goldbright">manage</span> the network.
              </h2>
              <p className="mt-3 text-[13px] leading-relaxed text-mocha-secondary">
                A small service makes the network changes, so the app itself runs without admin rights. You approve it once.
              </p>
              <div className="mt-4 flex items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.02] px-4 py-3">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-mocha-gold ${installing ? "animate-pulse" : ""}`}>
                  <ShieldIcon className="h-4 w-4" />
                </span>
                <span role="status" className="min-w-0 font-mono text-[11px] leading-relaxed text-mocha-muted">
                  {installing ? "Waiting for your approval..." : helperError || "Windows asks for permission when you install."}
                </span>
              </div>
              <button type="button" onClick={onDone} className="link mt-3">
                Do this later
              </button>
            </div>
          )}
        </div>

        <div className="mt-5 flex shrink-0 items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => go(step - 1)}
            disabled={step === 0 || busy || signedIn}
            aria-label="Previous step"
            className="glass-button btn-ghost flex h-11 w-11 items-center justify-center rounded-full text-mocha-secondary hover:text-mocha-primary disabled:cursor-default disabled:opacity-30"
          >
            <StepArrow flip />
          </button>
          <div className="w-16 text-center font-mono text-[11px] text-mocha-dim">{STEP_NAMES[step]}</div>
          <button
            type="submit"
            disabled={primaryDisabled}
            className="glass-button btn-gold group flex min-w-[168px] items-center justify-between gap-3 rounded-full py-1.5 pl-6 pr-1.5 text-sm font-semibold disabled:opacity-40"
          >
            <span>{primaryLabel}</span>
            <span className={`flex h-8 w-8 items-center justify-center rounded-full bg-black/10 transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:translate-x-0.5 ${busy || installing ? "animate-pulse" : ""}`}>
              <StepArrow />
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
