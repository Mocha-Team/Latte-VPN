import { EventsOn } from "../wailsjs/runtime/runtime";
import { countryName } from "./components/countries";

export interface Status {
  connected: boolean;
  connecting: boolean;
  locationId: string;
  kind: string;
  profileId: string;
  signedIn: boolean;
  helperInstalled: boolean;
  helperOutdated: boolean;
  helperError: string;
}

export interface Usage {
  usedBytes: number;
  limitBytes?: number | null;
  resetsAt: string;
  blocked: boolean;
}

export interface BlockedEvent extends Usage {
  disconnected: boolean;
}

export interface HelperEvent {
  state: "installing" | "done" | "error";
  message: string;
}

export interface UpdateInfo {
  version: string;
  notes: string;
}

export interface ErrorEvent {
  code: string;
  message: string;
}

export interface Location {
  id: string;
  name: string;
  countryCode: string;
  online: boolean;
}

export function groupByCountry(locations: Location[]): Location[][] {
  const groups = new Map<string, Location[]>();
  for (const location of locations) groups.set(location.countryCode, [...(groups.get(location.countryCode) ?? []), location]);
  return [...groups.values()].sort(([a], [b]) => countryName(a.countryCode).localeCompare(countryName(b.countryCode)));
}

export interface Profile {
  id: string;
  name: string;
  endpoint: string;
}

interface EventPayloads {
  "vpn:status": Status;
  "vpn:usage": Usage;
  "vpn:blocked": BlockedEvent;
  "vpn:helper": HelperEvent;
  "vpn:error": ErrorEvent;
  "vpn:update": UpdateInfo;
}

export function onEvent<K extends keyof EventPayloads>(name: K, handler: (payload: EventPayloads[K]) => void): () => void {
  return EventsOn(name, handler);
}

export function parseError(err: unknown): ErrorEvent {
  const raw = err instanceof Error ? err.message : String(err);
  const match = /^([a-z_]+): ([\s\S]*)$/.exec(raw);
  return match ? { code: match[1], message: match[2] } : { code: "unknown", message: raw };
}

export function friendlyError({ code, message }: ErrorEvent): string {
  switch (code) {
    case "network":
      return "Could not reach mocha. Check your connection.";
    case "blocked":
      return "Weekly data limit reached.";
    case "tunnel_failed":
      return "The VPN could not start. Try again or pick another server.";
    case "helper_missing":
      return "Allow Latte VPN to manage the network first.";
    case "helper_outdated":
      return "Update the VPN service to continue.";
    case "rate_limited":
      return "Too many requests. Wait a moment and try again.";
    case "unauthorized":
      return "Your session expired. Sign in again.";
    case "not_signed_in":
      return "Sign in to use Latte servers.";
    case "profile_not_found":
      return "That config no longer exists.";
    default:
      return message || "Something went wrong. Try again.";
  }
}

export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = Math.max(0, bytes);
  let unit = 0;
  const text = () => (unit === 0 || value >= 10 ? String(Math.round(value)) : value.toFixed(1));
  while (unit < units.length - 1 && (value >= 1000 || Number(text()) >= 1000)) {
    value /= 1000;
    unit++;
  }
  return `${text()} ${units[unit]}`;
}

export function formatReset(resetsAt: string): string {
  const date = new Date(resetsAt);
  if (!resetsAt || Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
