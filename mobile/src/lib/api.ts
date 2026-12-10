import type { CrashReport } from "./crash";

export const DEFAULT_BASE_URL = "https://api.mocha.my";

const ALLOWED_HOSTS = ["api.mocha.my", "mocha.my"];

const TIMEOUT_MS = 30_000;
const MAX_BODY_BYTES = 1024 * 1024;
const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

export type Location = { id: string; name: string; countryCode: string; online: boolean };
export type Usage = { usedBytes: number; limitBytes: number | null; resetsAt: string; blocked: boolean };
export type Device = { id: string; name: string; platform: string; nodeId: string; address: string; createdAt: string };
export type DeviceConfig = {
  address: string;
  dns: string[];
  serverPublicKey: string;
  endpoint: string;
  allowedIps: string[];
  mtu: number;
  keepalive: number;
};
export type DeviceWithConfig = { device: Device; config: DeviceConfig };
export type RegisterInput = { name: string; platform: string; publicKey: string; nodeId: string };

export type ApiContext = {
  baseUrl: string;
  getKey: () => string | null;
  fetchImpl?: typeof fetch;
};

const messages: Record<string, string> = {
  vpn_disabled: "The VPN is not enabled for this account.",
  device_limit: "You already have 5 devices registered. Remove one on the website and try again.",
  duplicate_name: "A device with this name is already registered. Remove it on the website or rename this device.",
  duplicate_key: "This device key is already registered. Try again.",
  node_unavailable: "That location is unavailable right now, try another one",
  node_full: "That location is full right now, try another one",
  invalid_request: "The server rejected the request. Update the app and try again.",
  device_not_found: "This device is no longer registered. Connect again to register it.",
  invalid_key: "This device key was rejected. Try again.",
  unauthorized: "Key not recognised. Use a VPN app key from mocha.my/api-keys.",
  rate_limited: "Too many requests. Wait a moment and try again.",
  network: "Could not reach Mocha. Check your connection.",
  vpn_permission_denied: "Allow the VPN permission to connect.",
  invalid_config: "The server sent an invalid VPN configuration",
  tunnel_failed: "The VPN could not start. Try again or pick another location.",
  no_activity: "Open the app and try again",
  disconnect_failed: "The VPN could not be stopped. Turn it off in Android settings.",
  blocked: "Weekly data limit reached.",
  storage: "Could not save your VPN settings on this device",
  unknown: "Something went wrong, try again",
};

export function messageFor(code: string): string {
  return messages[code] ?? "Something went wrong. Try again.";
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string = messageFor(code)) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

function assertSafeBaseUrl(baseUrl: string): string {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error("Invalid API base URL");
  }
  const loopback = url.protocol === "http:" && LOOPBACK_HOSTS.includes(url.hostname);
  if (!loopback) {
    if (url.protocol !== "https:") throw new Error("API base URL must use https");
    if (!ALLOWED_HOSTS.includes(url.hostname)) throw new Error("API base URL host is not allowed");
  }
  return url.origin;
}

function codeFromBody(status: number, body: unknown): string {
  if (status === 401) return "unauthorized";
  if (status === 429) return "rate_limited";
  const candidate = (body as { error?: unknown } | null)?.error;
  return typeof candidate === "string" && /^[a-z_]+$/.test(candidate) ? candidate : "server_error";
}

export function createApi(ctx: ApiContext) {
  const origin = assertSafeBaseUrl(ctx.baseUrl);
  const doFetch = ctx.fetchImpl ?? fetch;

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json", Connection: "close" };
    const key = ctx.getKey();
    if (key) headers.Authorization = `Bearer ${key}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let status: number;
    let text: string;
    try {
      const response = await doFetch(origin + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: controller.signal,
      });
      status = response.status;
      if (Number(response.headers.get("content-length")) > MAX_BODY_BYTES) {
        throw new ApiError(status, "server_error");
      }
      text = await response.text();
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(0, "network");
    } finally {
      clearTimeout(timer);
    }
    if (text.length > MAX_BODY_BYTES) throw new ApiError(status, "server_error");

    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    if (status < 200 || status >= 300) throw new ApiError(status, codeFromBody(status, parsed));
    if (status === 204) return undefined as T;
    if (parsed === null) throw new ApiError(status, "server_error");
    return parsed as T;
  }

  const devicePath = (id: string) => `/api/vpn/devices/${encodeURIComponent(id)}`;

  return {
    getLocations: async () => (await request<{ locations: Location[] }>("GET", "/api/vpn/locations")).locations,
    getUsage: () => request<Usage>("GET", "/api/vpn/usage"),
    ping: async () => {
      const url = `${origin}/api/ping`;
      const timed = async (headers?: Record<string, string>) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        const started = Date.now();
        try {
          await doFetch(url, { method: "HEAD", headers, redirect: "error", signal: controller.signal });
          return Date.now() - started;
        } finally {
          clearTimeout(timer);
        }
      };
      await timed({ Connection: "close" });
      await timed();
      return Math.max(1, Math.min(await timed(), await timed()));
    },
    getPublicIp: async () => (await request<{ ip: string | null }>("GET", "/api/vpn/ip")).ip,
    getDevices: async () => (await request<{ devices: Device[] }>("GET", "/api/vpn/devices")).devices,
    registerDevice: (input: RegisterInput) => request<DeviceWithConfig>("POST", "/api/vpn/devices", input),
    moveDevice: (id: string, nodeId: string) => request<DeviceWithConfig>("PATCH", devicePath(id), { nodeId }),
    reportCrash: (report: CrashReport) => request<void>("POST", "/api/vpn/crash", report),
    deleteDevice: (id: string) => request<{ success: boolean }>("DELETE", devicePath(id)),
  };
}
