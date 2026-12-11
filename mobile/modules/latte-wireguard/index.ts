import { requireNativeModule, type EventSubscription } from "expo-modules-core";
import { getPermissionsAsync, requestPermissionsAsync } from "expo-notifications";
import {
  validateMonitorConfig,
  validateTunnelConfig,
  type MonitorConfig,
  type TunnelConfig,
} from "./src/validation";

export { validateMonitorConfig, validateTunnelConfig };
export type { MonitorConfig, TunnelConfig };

export type KeyPair = { privateKey: string; publicKey: string };
export type StatusEvent = { connected: boolean };
export type BlockedEvent = { usedBytes: number; limitBytes: number | null; resetsAt: string };

type Events = {
  status: (event: StatusEvent) => void;
  blocked: (event: BlockedEvent) => void;
};

type NativeWireguard = {
  generateKeyPair(): Promise<KeyPair>;
  prepareNotifications(): Promise<void>;
  requestPermission(): Promise<boolean>;
  up(config: TunnelConfig, monitor: MonitorConfig | null): Promise<void>;
  down(): Promise<void>;
  status(): Promise<StatusEvent>;
  publicIp(monitor: MonitorConfig): Promise<string | null>;
  addListener<Name extends keyof Events>(name: Name, listener: Events[Name]): EventSubscription;
};

const native = requireNativeModule<NativeWireguard>("LatteWireguard");

export function generateKeyPair(): Promise<KeyPair> {
  return native.generateKeyPair();
}

export function requestPermission(): Promise<boolean> {
  return native.requestPermission();
}

export function up(config: TunnelConfig, monitor: MonitorConfig | null): Promise<void> {
  const problem = validateTunnelConfig(config) ?? (monitor ? validateMonitorConfig(monitor) : null);
  if (problem) return Promise.reject(Object.assign(new Error(problem), { code: "invalid_config" }));
  return native.up(config, monitor);
}

export function down(): Promise<void> {
  return native.down();
}

export function status(): Promise<StatusEvent> {
  return native.status();
}

export function publicIp(monitor: MonitorConfig): Promise<string | null> {
  const problem = validateMonitorConfig(monitor);
  if (problem) return Promise.reject(Object.assign(new Error(problem), { code: "invalid_config" }));
  return native.publicIp(monitor);
}

export function addStatusListener(listener: Events["status"]): EventSubscription {
  return native.addListener("status", listener);
}

export function addBlockedListener(listener: Events["blocked"]): EventSubscription {
  return native.addListener("blocked", listener);
}

export async function requestNotificationPermission(): Promise<boolean> {
  await native.prepareNotifications();
  const current = await getPermissionsAsync();
  if (current.granted) return true;
  const requested = await requestPermissionsAsync();
  return requested.granted;
}
