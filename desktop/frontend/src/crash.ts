import { ReportCrash } from "../wailsjs/go/main/App";

const MIN_INTERVAL_MS = 30_000;
let lastReportAt = 0;

function report(message: string, stack: string | undefined) {
  const now = Date.now();
  if (now - lastReportAt < MIN_INTERVAL_MS) return;
  lastReportAt = now;
  void ReportCrash(message.slice(0, 500), stack ?? "").catch(() => undefined);
}

export function installCrashReporting() {
  window.addEventListener("error", (event) => report(event.message, event.error?.stack));
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    report(reason instanceof Error ? reason.message : String(reason), reason instanceof Error ? reason.stack : undefined);
  });
}
