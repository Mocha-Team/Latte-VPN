import { useCallback, useState } from "react";
import { Titlebar } from "./Titlebar";
import { Home } from "./Home";
import { Settings } from "./Settings";
import { useVpn } from "./hooks";
import { ToastStack, type Notice, type NoticeTone } from "./components/Toasts";
import { Startup } from "./components/Startup";
import { Welcome } from "./components/Welcome";

let noticeSeq = 0;
const SETUP_KEY = "latte-setup";

export default function App() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [setupDone, setSetupDone] = useState(() => localStorage.getItem(SETUP_KEY) === "done");

  const notify = useCallback((text: string, tone: NoticeTone = "info") => {
    const id = ++noticeSeq;
    setNotices((list) => [...list, { id, text, tone }].slice(-3));
  }, []);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const dismissNotice = useCallback((id: number) => setNotices((list) => list.filter((n) => n.id !== id)), []);

  const finishSetup = useCallback(() => {
    localStorage.setItem(SETUP_KEY, "done");
    setSetupDone(true);
  }, []);

  const vpn = useVpn(notify);
  const { status } = vpn;

  let screen;
  let atHome = false;
  if (status === null && vpn.statusFailed) {
    screen = (
      <div role="alert" className="rise-in flex h-full flex-col items-center justify-center gap-4 px-8 text-center">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-mocha-muted">Service unavailable</p>
        <p className="text-sm text-mocha-secondary">Could not start the VPN service.</p>
        <button type="button" onClick={vpn.loadStatus} className="glass-button btn-gold rounded-full px-6 py-2.5 text-sm font-semibold">
          Try again
        </button>
      </div>
    );
  } else if (status === null) {
    screen = <Startup />;
  } else if (!setupDone && (!status.signedIn || vpn.needsHelper)) {
    screen = <Welcome vpn={vpn} onDone={finishSetup} />;
  } else {
    atHome = true;
    screen = <Home vpn={vpn} />;
  }

  return (
    <div className="h-screen w-screen overflow-hidden bg-mocha-bg pt-9 font-ui text-mocha-primary">
      <Titlebar onSignOut={status?.signedIn ? () => void vpn.signOut() : undefined} onSettings={atHome ? () => setSettingsOpen(true) : undefined} />
      {screen}
      {atHome && settingsOpen && <Settings onClose={closeSettings} />}
      <ToastStack notices={notices} onDismiss={dismissNotice} />
    </div>
  );
}
