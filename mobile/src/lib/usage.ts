import type { Usage } from "./api";

const FALLBACK_INTERVAL_MS = 30_000;

export type UsageWatcherOptions = {
  fetch: () => Promise<Usage>;
  onBlocked: (usage: Usage) => void;
  onUpdate: (usage: Usage) => void;
  intervalMs: () => number;
  setTimeoutImpl?: typeof setTimeout;
  clearTimeoutImpl?: typeof clearTimeout;
};

function attempt(fn: () => void) {
  try {
    fn();
  } catch {
    return;
  }
}

export function createUsageWatcher(options: UsageWatcherOptions) {
  const schedule = options.setTimeoutImpl ?? setTimeout;
  const cancel = options.clearTimeoutImpl ?? clearTimeout;
  let running = false;
  let announced = false;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function nextDelay() {
    try {
      return options.intervalMs();
    } catch {
      return FALLBACK_INTERVAL_MS;
    }
  }

  async function poll(current: number) {
    let usage: Usage | null = null;
    try {
      usage = await options.fetch();
    } catch {
      usage = null;
    }
    if (current !== generation) return;
    if (usage) {
      const latest = usage;
      attempt(() => options.onUpdate(latest));
      if (latest.blocked && !announced) {
        announced = true;
        attempt(() => options.onBlocked(latest));
      }
      if (!latest.blocked) announced = false;
      if (current !== generation) return;
    }
    timer = schedule(() => void poll(current), nextDelay());
  }

  return {
    start() {
      if (running) return;
      running = true;
      announced = false;
      generation += 1;
      void poll(generation);
    },
    stop() {
      if (!running) return;
      running = false;
      generation += 1;
      if (timer !== null) cancel(timer);
      timer = null;
    },
    pollNow() {
      if (!running) return;
      generation += 1;
      if (timer !== null) cancel(timer);
      timer = null;
      void poll(generation);
    },
    rearm() {
      announced = false;
    },
  };
}
