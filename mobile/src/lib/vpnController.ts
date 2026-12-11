import { ApiError, messageFor, type Device, type DeviceConfig, type DeviceWithConfig, type RegisterInput, type Usage } from "./api";
import type { StoredDevice } from "./deviceStore";
import { blockIpv6, cidrContains, type MonitorConfig, type TunnelConfig } from "../../modules/latte-wireguard/src/validation";

const MAX_NAME_LENGTH = 64;
const SUFFIX_LENGTH = 5;
const CONNECTED_INTERVAL_SECONDS = 30;
const DOWN_ATTEMPTS = 3;
const DOWN_RETRY_MS = 1000;
const CLEANUP_TIMEOUT_MS = 5000;
const MAX_STATUS_RECHECKS = 3;
const NATIVE_CODES = ["invalid_config", "vpn_permission_denied", "tunnel_failed", "no_activity"];

export type VpnSource = "account" | "profile";

export type VpnState = {
  connected: boolean;
  connecting: boolean;
  source: VpnSource | null;
  locationId: string | null;
  profileId: string | null;
  blocked: Usage | null;
  usage: Usage | null;
  error: string | null;
  notificationsDenied: boolean;
};

type BlockedPayload = { usedBytes: number; limitBytes: number | null; resetsAt: string };

export type VpnDeps = {
  api: {
    getUsage: () => Promise<Usage>;
    getDevices: () => Promise<Device[]>;
    registerDevice: (input: RegisterInput) => Promise<DeviceWithConfig>;
    moveDevice: (id: string, nodeId: string) => Promise<DeviceWithConfig>;
    deleteDevice: (id: string) => Promise<unknown>;
  };
  deviceStore: {
    getStoredDevice: () => Promise<StoredDevice | null>;
    saveDevice: (device: StoredDevice) => Promise<void>;
    clearDeviceState: () => Promise<void>;
  };
  wireguard: {
    generateKeyPair: () => Promise<{ privateKey: string; publicKey: string }>;
    requestPermission: () => Promise<boolean>;
    up: (config: TunnelConfig, monitor: MonitorConfig | null) => Promise<void>;
    down: () => Promise<void>;
    status: () => Promise<{ connected: boolean }>;
    addStatusListener: (listener: (event: { connected: boolean }) => void) => { remove: () => void };
    addBlockedListener: (listener: (event: BlockedPayload) => void) => { remove: () => void };
  };
  profiles: {
    getActive: () => Promise<string | null>;
    setActive: (id: string | null) => Promise<void>;
  };
  notifications: { requestPermission: () => Promise<boolean> };
  customDns: () => Promise<string[]>;
  getApiKey: () => string | null;
  baseUrl: string;
  hostname: () => string;
  platform: "android";
  randomHex: () => string;
  sleep: (ms: number) => Promise<void>;
};

export function preferredDeviceName(modelName: string | null, deviceName: string | null): string {
  return modelName?.trim() || deviceName?.trim() || "android";
}

export class VpnError extends Error {
  readonly code: string;
  readonly resetsAt?: string;

  constructor(code: string, resetsAt?: string) {
    super(messageFor(code));
    this.name = "VpnError";
    this.code = code;
    this.resetsAt = resetsAt;
  }
}

function toVpnError(error: unknown, fallback: string): VpnError {
  if (error instanceof VpnError) return error;
  if (error instanceof ApiError) return new VpnError(error.code);
  const code = (error as { code?: unknown } | null)?.code;
  return new VpnError(typeof code === "string" && NATIVE_CODES.includes(code) ? code : fallback);
}

function isApiCode(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code;
}

function truncate(value: string, limit: number): string {
  return Array.from(value).slice(0, limit).join("");
}

type Keys = { privateKey: string; publicKey: string };
type Attached = { device: Device; config: DeviceConfig; name: string; keys: Keys; registered: boolean };

export function createVpnController(deps: VpnDeps) {
  let state: VpnState = { connected: false, connecting: false, source: null, locationId: null, profileId: null, blocked: null, usage: null, error: null, notificationsDenied: false };
  const listeners = new Set<() => void>();
  let tail: Promise<unknown> = Promise.resolve();
  let notificationsAsked = false;
  let pendingConnects = 0;
  let connectInFlight = false;
  let blockedDuringConnect = false;
  let dropsDuringConnect = 0;

  function setState(patch: Partial<VpnState>) {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  }

  function setLive(connected: boolean) {
    setState(connected ? { connected } : { connected, source: null, profileId: null });
  }

  function clearActiveProfile() {
    return deps.profiles.setActive(null).catch(() => undefined);
  }

  async function tearDown() {
    if (!state.connected) return;
    await downOrFail();
    setLive(false);
    await clearActiveProfile();
  }

  async function confirmStillUp() {
    let checkedDrops = 0;
    let statusReads = 0;
    while (dropsDuringConnect !== checkedDrops) {
      if (statusReads > MAX_STATUS_RECHECKS) throw new VpnError("tunnel_failed");
      checkedDrops = dropsDuringConnect;
      statusReads += 1;
      const live = await deps.wireguard.status().catch(() => ({ connected: false }));
      if (!live.connected) throw new VpnError("tunnel_failed");
    }
  }

  function serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  }

  async function prepareTunnel(tunnel: TunnelConfig): Promise<TunnelConfig> {
    const ipv6 = tunnel.address.includes(":");
    const dns = (await deps.customDns()).filter(
      (server) => server.includes(":") === ipv6 && tunnel.allowedIps.some((cidr) => cidrContains(cidr, server)),
    );
    return blockIpv6(dns.length > 0 ? { ...tunnel, dns } : tunnel);
  }

  async function askForNotifications() {
    if (notificationsAsked) return;
    notificationsAsked = true;
    const granted = await deps.notifications.requestPermission().catch(() => false);
    if (!granted) setState({ notificationsDenied: true });
  }

  function deviceName(): string {
    return truncate(deps.hostname().trim(), MAX_NAME_LENGTH) || "android";
  }

  async function register(nodeId: string, initialName: string, initialKeys: Keys): Promise<Attached> {
    let name = initialName;
    let keys = initialKeys;
    let renamed = false;
    let rekeyed = false;
    for (;;) {
      try {
        const { device, config } = await deps.api.registerDevice({ name, platform: deps.platform, publicKey: keys.publicKey, nodeId });
        return { device, config, name, keys, registered: true };
      } catch (error) {
        if (isApiCode(error, "duplicate_name") && !renamed) {
          renamed = true;
          name = `${truncate(name, MAX_NAME_LENGTH - SUFFIX_LENGTH)}-${deps.randomHex()}`;
        } else if (isApiCode(error, "duplicate_key") && !rekeyed) {
          rekeyed = true;
          keys = await deps.wireguard.generateKeyPair();
        } else {
          throw error;
        }
      }
    }
  }

  async function attach(stored: StoredDevice | null, nodeId: string): Promise<Attached> {
    if (!stored) return register(nodeId, deviceName(), await deps.wireguard.generateKeyPair());
    const keys = { privateKey: stored.privateKey, publicKey: stored.publicKey };
    const devices = await deps.api.getDevices();
    if (devices.some((device) => device.id === stored.deviceId)) {
      try {
        const { device, config } = await deps.api.moveDevice(stored.deviceId, nodeId);
        return { device, config, name: stored.name, keys, registered: false };
      } catch (error) {
        if (!isApiCode(error, "device_not_found")) throw error;
      }
    }
    return register(nodeId, stored.name, keys);
  }

  async function connectLocked(nodeId: string): Promise<void> {
    setState({ error: null });
    let mutated = false;
    connectInFlight = true;
    blockedDuringConnect = false;
    dropsDuringConnect = 0;
    try {
      const usage = await deps.api.getUsage();
      if (usage.blocked) {
        setState({ blocked: usage });
        throw new VpnError("blocked", usage.resetsAt);
      }
      await askForNotifications();
      if (!(await deps.wireguard.requestPermission())) throw new VpnError("vpn_permission_denied");
      const apiKey = deps.getApiKey();
      if (!apiKey) throw new VpnError("unauthorized");
      if (state.source === "profile") await tearDown();

      const stored = await deps.deviceStore.getStoredDevice();
      const attached = await attach(stored, nodeId);
      mutated = true;
      const record: StoredDevice = {
        ...attached.keys,
        deviceId: attached.device.id,
        name: attached.name,
        locationId: stored?.locationId ?? null,
      };
      try {
        await deps.deviceStore.saveDevice(record);
      } catch (error) {
        if (attached.registered) await deps.api.deleteDevice(attached.device.id).catch(() => undefined);
        throw toVpnError(error, "storage");
      }

      const { config } = attached;
      await deps.wireguard.up(
        await prepareTunnel({
          privateKey: attached.keys.privateKey,
          address: config.address,
          dns: config.dns,
          mtu: config.mtu,
          serverPublicKey: config.serverPublicKey,
          endpoint: config.endpoint,
          allowedIps: config.allowedIps,
          keepalive: config.keepalive,
        }),
        { baseUrl: deps.baseUrl, apiKey, connectedIntervalSeconds: CONNECTED_INTERVAL_SECONDS },
      );
      try {
        await deps.deviceStore.saveDevice({ ...record, locationId: nodeId });
      } catch (error) {
        throw toVpnError(error, "storage");
      }
      setState({ locationId: nodeId });
      if (blockedDuringConnect) {
        await enforceLocked();
        return;
      }
      const latest = await deps.api.getUsage().catch(() => null);
      if (latest?.blocked) {
        setState({ blocked: latest });
        await enforceLocked();
        return;
      }
      await confirmStillUp();
      setState({ connected: true, source: "account", profileId: null, blocked: null, usage: latest, error: null });
    } catch (error) {
      const failure = toVpnError(error, mutated ? "tunnel_failed" : "unknown");
      if (mutated) {
        await deps.wireguard.down().catch(() => undefined);
        setState({ connected: false });
      } else if (dropsDuringConnect > 0) {
        const live = await deps.wireguard.status().catch(() => ({ connected: false }));
        setState({ connected: live.connected });
      }
      setState({ error: failure.code });
      throw failure;
    } finally {
      connectInFlight = false;
      blockedDuringConnect = false;
      dropsDuringConnect = 0;
    }
  }

  async function connectProfileLocked(id: string, tunnel: TunnelConfig): Promise<void> {
    setState({ error: null });
    await tearDown();
    connectInFlight = true;
    dropsDuringConnect = 0;
    let mutated = false;
    try {
      if (!(await deps.wireguard.requestPermission())) throw new VpnError("vpn_permission_denied");
      mutated = true;
      await deps.wireguard.up(await prepareTunnel(tunnel), null);
      await confirmStillUp();
      await deps.profiles.setActive(id).catch(() => undefined);
      setState({ connected: true, source: "profile", profileId: id, blocked: null, error: null });
    } catch (error) {
      const failure = toVpnError(error, mutated ? "tunnel_failed" : "unknown");
      if (mutated) {
        await deps.wireguard.down().catch(() => undefined);
        setLive(false);
      }
      setState({ error: failure.code });
      throw failure;
    } finally {
      connectInFlight = false;
      dropsDuringConnect = 0;
    }
  }

  async function downWithRetry(): Promise<boolean> {
    for (let attempt = 0; attempt < DOWN_ATTEMPTS; attempt += 1) {
      if (attempt > 0) await deps.sleep(DOWN_RETRY_MS);
      try {
        await deps.wireguard.down();
        return true;
      } catch {
        continue;
      }
    }
    return false;
  }

  async function enforceLocked() {
    const current = await deps.wireguard.status().catch(() => ({ connected: false }));
    if (!current.connected) {
      setState({ connected: false, error: null });
      return;
    }
    if (await downWithRetry()) {
      setState({ connected: false, error: null });
      return;
    }
    setState({ connected: true, error: "disconnect_failed" });
  }

  function handleBlocked(event: BlockedPayload) {
    if (state.connected && state.source === "profile") return;
    if (connectInFlight) blockedDuringConnect = true;
    setState({ blocked: { ...event, blocked: true }, connected: false });
    void serialize(enforceLocked);
  }

  async function downOrFail() {
    try {
      await deps.wireguard.down();
    } catch {
      setState({ error: "disconnect_failed" });
      throw new VpnError("disconnect_failed");
    }
  }

  function withTimeout(task: Promise<unknown>): Promise<unknown> {
    return Promise.race([task, deps.sleep(CLEANUP_TIMEOUT_MS)]).catch(() => undefined);
  }

  return {
    getState: () => state,

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    init() {
      let disposed = false;
      const subscriptions = [
        deps.wireguard.addStatusListener(({ connected }) => {
          if (!connected && connectInFlight) {
            dropsDuringConnect += 1;
            return;
          }
          setLive(connected);
        }),
        deps.wireguard.addBlockedListener(handleBlocked),
      ];
      void Promise.all([
        deps.wireguard.status().catch(() => ({ connected: false })),
        deps.deviceStore.getStoredDevice().catch(() => null),
        deps.profiles.getActive().catch(() => null),
      ]).then(([native, stored, activeProfile]) => {
        if (disposed) return;
        const source: VpnSource | null = !native.connected ? null : activeProfile ? "profile" : stored ? "account" : null;
        setState({
          connected: native.connected,
          source,
          profileId: source === "profile" ? activeProfile : null,
          locationId: stored?.locationId ?? state.locationId,
        });
        if (!native.connected && activeProfile) void clearActiveProfile();
      });
      return () => {
        disposed = true;
        subscriptions.forEach((subscription) => subscription.remove());
      };
    },

    enforceCap(usage: Usage) {
      if (state.connected && state.source === "profile") return Promise.resolve();
      setState({ blocked: usage });
      return serialize(enforceLocked);
    },

    connect(nodeId: string) {
      pendingConnects += 1;
      setState({ connecting: true });
      return serialize(() => connectLocked(nodeId)).finally(() => {
        pendingConnects -= 1;
        setState({ connecting: pendingConnects > 0 });
      });
    },

    connectProfile(id: string, tunnel: TunnelConfig) {
      pendingConnects += 1;
      setState({ connecting: true });
      return serialize(() => connectProfileLocked(id, tunnel)).finally(() => {
        pendingConnects -= 1;
        setState({ connecting: pendingConnects > 0 });
      });
    },

    disconnect: () =>
      serialize(async () => {
        await downOrFail();
        setLive(false);
        setState({ error: null });
        await clearActiveProfile();
      }),

    refresh: () =>
      serialize(async () => {
        const native = await deps.wireguard.status().catch(() => null);
        if (native) setLive(native.connected);
        if (!state.blocked) return;
        const usage = await deps.api.getUsage().catch(() => null);
        if (usage && !usage.blocked) setState({ blocked: null });
      }),

    signOutCleanup: () =>
      serialize(async () => {
        const keepTunnel = state.connected && state.source === "profile";
        if (!keepTunnel) await downOrFail();
        const stored = await deps.deviceStore.getStoredDevice().catch(() => null);
        if (stored) await withTimeout(deps.api.deleteDevice(stored.deviceId));
        await deps.deviceStore.clearDeviceState();
        if (!keepTunnel) setLive(false);
        setState({ locationId: null, blocked: null, usage: null, error: null });
      }),
  };
}
