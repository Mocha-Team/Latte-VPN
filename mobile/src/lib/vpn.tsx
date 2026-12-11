import * as Device from "expo-device";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { AppState } from "react-native";
import * as wireguard from "../../modules/latte-wireguard";
import { ApiError, createApi, DEFAULT_BASE_URL, type Location, type Usage } from "./api";
import { useAuth } from "./auth";
import { deviceStore } from "./deviceStore";
import { dnsStore } from "./dns";
import { errorText, isCapped } from "./format";
import { profileStore, type Profile } from "./profiles";
import { useToast } from "./toast";
import { createUsageWatcher } from "./usage";
import { createVpnController, preferredDeviceName, VpnError, type VpnSource, type VpnState } from "./vpnController";

const CONNECTED_POLL_MS = 30_000;
const IDLE_POLL_MS = 5 * 60_000;
const MAX_TIMER_MS = 2 ** 31 - 1;

type LocationsStatus = "loading" | "ready" | "failed";

export type Selection = { source: VpnSource; id: string };

type VpnValue = {
  state: VpnState;
  signedIn: boolean;
  locations: Location[];
  locationsStatus: LocationsStatus;
  usage: Usage | null;
  capped: boolean;
  profiles: Profile[];
  selection: Selection | null;
  active: Selection | null;
  disconnecting: boolean;
  signingOut: boolean;
  originIp: string | null;
  exitIp: string | null;
  pingMs: number | null;
  connectSelected: () => Promise<void>;
  disconnect: () => Promise<void>;
  select: (selection: Selection) => void;
  loadLocations: () => Promise<void>;
  refreshAll: () => Promise<void>;
  signOut: () => Promise<void>;
  addProfile: (text: string, name: string) => Promise<void>;
  removeProfile: (id: string) => Promise<void>;
};

const VpnContext = createContext<VpnValue | null>(null);

let currentKey: string | null = null;

function createServices(getKey: () => string | null) {
  const api = createApi({ baseUrl: DEFAULT_BASE_URL, getKey });
  const controller = createVpnController({
    api,
    deviceStore,
    wireguard,
    profiles: profileStore,
    notifications: { requestPermission: wireguard.requestNotificationPermission },
    customDns: dnsStore.get,
    getApiKey: getKey,
    baseUrl: DEFAULT_BASE_URL,
    hostname: () => preferredDeviceName(Device.modelName, Device.deviceName),
    platform: "android",
    randomHex: () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, "0"),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  return { api, controller };
}

const { api, controller } = createServices(() => currentKey);

export function VpnProvider({ children }: { children: ReactNode }) {
  const { apiKey, signOut: signOutAuth } = useAuth();
  const signedIn = apiKey !== null;
    const { show } = useToast();
  const watcherRef = useRef<ReturnType<typeof createUsageWatcher> | null>(null);
  const previousConnected = useRef(false);
  const notifiedDenied = useRef(false);
  const state = useSyncExternalStore(controller.subscribe, controller.getState);

  const [locations, setLocations] = useState<Location[]>([]);
  const [locationsStatus, setLocationsStatus] = useState<LocationsStatus>("loading");
  const [usage, setUsage] = useState<Usage | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [picked, setPicked] = useState<Selection | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [originIp, setOriginIp] = useState<string | null>(null);
  const [exitIp, setExitIp] = useState<string | null>(null);
  const originRef = useRef<string | null>(null);
  const [pingMs, setPingMs] = useState<number | null>(null);

  useEffect(() => {
    currentKey = apiKey;
  }, [apiKey]);

  const report = useCallback(
    (error: unknown) => {
      if (error instanceof VpnError || error instanceof ApiError) {
        show(errorText(error.code, error instanceof VpnError ? error.resetsAt : undefined), "error");
      } else {
        show(error instanceof Error ? error.message : errorText("unknown"), "error");
      }
    },
    [show],
  );

  const applyLocations = useCallback((list: Location[]) => {
    setLocations(list);
    setLocationsStatus("ready");
  }, []);

  const failLocations = useCallback(() => setLocationsStatus("failed"), []);

  const fetchLocations = useCallback(() => api.getLocations().then(applyLocations, failLocations), [applyLocations, failLocations]);

  const loadLocations = useCallback(() => {
    setLocationsStatus((current) => (current === "failed" ? "loading" : current));
    return fetchLocations();
  }, [fetchLocations]);

  const refreshUsage = useCallback(() => api.getUsage().then(setUsage, () => undefined), []);

  const loadProfiles = useCallback(() => profileStore.list().then(setProfiles, () => undefined), []);

  useEffect(() => controller.init(), []);

  const connected = state.connected;
  const tunnelKey = state.source === "profile" ? state.profileId : state.locationId;

  useEffect(() => {
    if (!connected || state.source !== "account") return;
    let cancelled = false;
    const measure = () => {
      api.ping().then((ms) => !cancelled && setPingMs(ms), () => undefined);
    };
    const first = setTimeout(measure, 1500);
    const repeat = setInterval(measure, 10000);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(repeat);
      setPingMs(null);
    };
  }, [connected, tunnelKey, state.source]);

  useEffect(() => {
    if (!apiKey) return;
    let cancelled = false;
    (async () => {
      for (let attempt = 0; attempt < 4 && !cancelled; attempt++) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1200));
        const ip = await wireguard
          .publicIp({ baseUrl: DEFAULT_BASE_URL, apiKey, connectedIntervalSeconds: 30 })
          .catch(() => null);
        if (cancelled || !ip) continue;
        if (!connected) {
          originRef.current = ip;
          setOriginIp(ip);
          return;
        }
        if (ip !== originRef.current) {
          setExitIp(ip);
          return;
        }
      }
    })();
    return () => {
      cancelled = true;
      setExitIp(null);
    };
  }, [apiKey, connected, tunnelKey]);

  useEffect(() => {
    void loadProfiles();
  }, [loadProfiles]);

  useEffect(() => {
    if (signedIn) void fetchLocations();
  }, [signedIn, fetchLocations]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => setForeground(next === "active"));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!foreground) return;
    void controller.refresh();
    if (!signedIn) return;
    const watcher = createUsageWatcher({
      fetch: api.getUsage,
      onUpdate: setUsage,
      onBlocked: (blockedUsage) => void controller.enforceCap(blockedUsage),
      intervalMs: () => (controller.getState().connected ? CONNECTED_POLL_MS : IDLE_POLL_MS),
    });
    watcherRef.current = watcher;
    watcher.start();
    return () => {
      watcher.stop();
      watcherRef.current = null;
    };
  }, [foreground, signedIn]);

  useEffect(() => {
    if (previousConnected.current !== state.connected) watcherRef.current?.pollNow();
    previousConnected.current = state.connected;
  }, [state.connected]);

  useEffect(() => {
    if (!state.notificationsDenied || notifiedDenied.current) return;
    notifiedDenied.current = true;
    show("Notifications are off, you will not get a limit alert", "info");
  }, [state.notificationsDenied, show]);

  useEffect(() => {
    if (state.error === "disconnect_failed") watcherRef.current?.rearm();
  }, [state.error]);

  useEffect(() => {
    let previous = controller.getState().blocked;
    let lastPublished = controller.getState().usage;
    return controller.subscribe(() => {
      const next = controller.getState().blocked;
      if (next && next !== previous) setUsage(next);
      previous = next;
      const published = controller.getState().usage;
      if (published && published !== lastPublished) setUsage(published);
      lastPublished = published;
    });
  }, []);

  const visibleUsage = signedIn ? usage : null;
  const resetsAt = visibleUsage?.blocked ? visibleUsage.resetsAt : null;

  useEffect(() => {
    if (!resetsAt) return;
    const resetTime = Date.parse(resetsAt);
    if (Number.isNaN(resetTime)) return;
    const wait = Math.min(Math.max(resetTime - Date.now(), 0) + 1000, MAX_TIMER_MS);
    const timer = setTimeout(() => {
      void refreshUsage();
      void controller.refresh();
    }, wait);
    return () => clearTimeout(timer);
  }, [resetsAt, refreshUsage]);

  const visibleLocations = signedIn ? locations : [];
  const onlineIds = visibleLocations.filter((location) => location.online).map((location) => location.id);
  const active: Selection | null =
    state.source === "profile" && state.profileId
      ? { source: "profile", id: state.profileId }
      : signedIn && state.locationId
        ? { source: "account", id: state.locationId }
        : null;
  const only: Selection | null = onlineIds.length === 1 ? { source: "account", id: onlineIds[0] } : null;
  const selection = picked ?? active ?? only;

  async function connect(target: Selection) {
    setPicked(target);
    try {
      if (target.source === "profile") await controller.connectProfile(target.id, await profileStore.getConfig(target.id));
      else await controller.connect(target.id);
    } catch (error) {
      report(error);
      if (target.source === "account") void refreshUsage();
    }
  }

  async function disconnect() {
    setDisconnecting(true);
    try {
      await controller.disconnect();
    } catch (error) {
      report(error);
      void refreshUsage();
    } finally {
      setDisconnecting(false);
    }
  }

  async function signOut() {
    setSigningOut(true);
    try {
      await controller.signOutCleanup();
      await signOutAuth();
      setPicked((current) => (current?.source === "account" ? null : current));
    } catch (error) {
      report(error);
    } finally {
      setSigningOut(false);
    }
  }

  async function removeProfile(id: string) {
    try {
      const current = controller.getState();
      if (current.connected && current.profileId === id) await controller.disconnect();
      await profileStore.remove(id);
      await loadProfiles();
      setPicked((existing) => (existing?.source === "profile" && existing.id === id ? null : existing));
    } catch (error) {
      report(error);
    }
  }

  const value: VpnValue = {
    state,
    signedIn,
    locations: visibleLocations,
    locationsStatus,
    usage: visibleUsage,
    capped: isCapped(visibleUsage),
    profiles,
    selection,
    active,
    disconnecting,
    signingOut,
    originIp,
    exitIp,
    pingMs,
    connectSelected: async () => {
      if (selection) await connect(selection);
    },
    disconnect,
    select: setPicked,
    loadLocations,
    refreshAll: async () => void (await Promise.all(signedIn ? [loadLocations(), refreshUsage(), controller.refresh()] : [controller.refresh()])),
    signOut,
    addProfile: async (text, name) => {
      await profileStore.add(text, name);
      await loadProfiles();
    },
    removeProfile,
  };

  return <VpnContext.Provider value={value}>{children}</VpnContext.Provider>;
}

export function useVpn(): VpnValue {
  const value = useContext(VpnContext);
  if (!value) throw new Error("useVpn must be used inside VpnProvider");
  return value;
}
