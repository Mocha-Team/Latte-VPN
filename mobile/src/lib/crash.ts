const MAX_MESSAGE = 500;
const MAX_STACK = 6000;
const MIN_INTERVAL_MS = 30_000;

export type CrashReport = {
  platform: string;
  appVersion: string;
  message: string;
  stack?: string;
};

export function crashReportFrom(error: unknown, appVersion: string): CrashReport {
  const failure = error instanceof Error ? error : new Error(String(error));
  return {
    platform: "android",
    appVersion,
    message: (failure.message || failure.name).slice(0, MAX_MESSAGE),
    stack: failure.stack?.slice(0, MAX_STACK),
  };
}

export function installCrashReporting(appVersion: string, send: (report: CrashReport) => Promise<unknown>) {
  const previous = ErrorUtils.getGlobalHandler();
  let lastSentAt = 0;
  ErrorUtils.setGlobalHandler((error, isFatal) => {
    const now = Date.now();
    if (now - lastSentAt >= MIN_INTERVAL_MS) {
      lastSentAt = now;
      send(crashReportFrom(error, appVersion)).catch(() => undefined);
    }
    previous(error, isFatal);
  });
}
