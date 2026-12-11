export type TunnelConfig = {
  privateKey: string;
  address: string;
  dns: string[];
  mtu: number;
  serverPublicKey: string;
  endpoint: string;
  allowedIps: string[];
  keepalive: number;
  presharedKey?: string;
};

export type MonitorConfig = {
  baseUrl: string;
  apiKey: string;
  connectedIntervalSeconds: number;
};

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const BASE64_KEY = /^[A-Za-z0-9+/]{43}=$/;
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const IPV6_GROUP = /^[0-9a-fA-F]{1,4}$/;
const HOSTNAME =
  /^(?=.{1,253}$)[0-9A-Za-z](?:[0-9A-Za-z-]{0,61}[0-9A-Za-z])?(?:\.[0-9A-Za-z](?:[0-9A-Za-z-]{0,61}[0-9A-Za-z])?)*$/;
const LAST_LABEL_STARTS_WITH_LETTER = /(?:^|\.)[A-Za-z][0-9A-Za-z-]*\.?$/;
const ENDPOINT =/^(?:\[([0-9a-fA-F:]+)\]|([A-Za-z0-9.-]+)):(\d{1,5})$/;
const PREFIX = /^\d{1,3}$/;
const API_KEY = /^[\x21-\x7e]{1,512}$/;
const MAX_LIST = 65;

function isIpv4(value: string) {
  return IPV4.test(value);
}

function isIpv6(value: string) {
  if (!/^[0-9a-fA-F:]+$/.test(value) || value.includes(":::")) return false;
  const halves = value.split("::");
  if (halves.length > 2) return false;
  const groups = halves.flatMap((half) => (half === "" ? [] : half.split(":")));
  if (!groups.every((group) => IPV6_GROUP.test(group))) return false;
  return halves.length === 1 ? groups.length === 8 : groups.length <= 7;
}

export function isIp(value: string) {
  return isIpv4(value) || isIpv6(value);
}

function ipBits(ip: string) {
  if (isIpv4(ip)) return ip.split(".").map((part) => Number(part).toString(2).padStart(8, "0")).join("");
  const [head, tail] = ip.split("::").map((half) => half.split(":").filter(Boolean));
  const groups = tail === undefined ? head : [...head, ...Array<string>(8 - head.length - tail.length).fill("0"), ...tail];
  return groups.map((group) => parseInt(group, 16).toString(2).padStart(16, "0")).join("");
}

export function cidrContains(cidr: string, ip: string) {
  const [base, prefix] = cidr.split("/");
  const baseBits = ipBits(base);
  const bits = ipBits(ip);
  return baseBits.length === bits.length && bits.startsWith(baseBits.slice(0, Number(prefix)));
}

function routesAllIpv4(cidrs: string[]) {
  const covers = (ip: string, bits: number) => cidrs.some((cidr) => cidr.endsWith(`/${bits}`) && cidrContains(cidr, ip));
  return covers("0.0.0.0", 0) || (covers("0.0.0.0", 1) && covers("128.0.0.0", 1));
}

export function blockIpv6(config: TunnelConfig): TunnelConfig {
  if (!routesAllIpv4(config.allowedIps) || config.allowedIps.includes("::/0")) return config;
  return { ...config, allowedIps: [...config.allowedIps, "::/0"] };
}

function isCidr(value: string) {
  const slash = value.lastIndexOf("/");
  if (slash < 0) return false;
  const address = value.slice(0, slash);
  const prefix = value.slice(slash + 1);
  if (!PREFIX.test(prefix)) return false;
  if (isIpv4(address)) return Number(prefix) <= 32;
  return isIpv6(address) && Number(prefix) <= 128;
}

function isEndpoint(value: string) {
  const match = ENDPOINT.exec(value);
  if (!match) return false;
  const port = Number(match[3]);
  if (port < 1 || port > 65535) return false;
  if (match[1] !== undefined) return isIpv6(match[1]);
  const host = match[2];
  if (/^[0-9.]+$/.test(host)) return isIpv4(host);
  return HOSTNAME.test(host) && LAST_LABEL_STARTS_WITH_LETTER.test(host);
}

function isIntegerInRange(value: unknown, min: number, max: number) {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function validateList(name: string, values: unknown, check: (value: string) => boolean) {
  if (!Array.isArray(values) || values.length === 0 || values.length > MAX_LIST) {
    return `${name} must have between 1 and ${MAX_LIST} entries`;
  }
  for (const value of values) {
    if (typeof value !== "string" || CONTROL_CHARACTERS.test(value) || !check(value)) {
      return `${name} has an invalid entry`;
    }
  }
  return null;
}

function validateString(name: string, value: unknown, check: (value: string) => boolean) {
  if (typeof value !== "string" || CONTROL_CHARACTERS.test(value) || !check(value)) {
    return `${name} is invalid`;
  }
  return null;
}

export function validateTunnelConfig(config: TunnelConfig): string | null {
  return (
    validateString("privateKey", config.privateKey, (v) => BASE64_KEY.test(v)) ??
    validateString("serverPublicKey", config.serverPublicKey, (v) => BASE64_KEY.test(v)) ??
    (config.presharedKey === undefined ? null : validateString("presharedKey", config.presharedKey, (v) => BASE64_KEY.test(v))) ??
    validateString("address", config.address, isCidr) ??
    validateString("endpoint", config.endpoint, isEndpoint) ??
    validateList("dns", config.dns, isIp) ??
    validateList("allowedIps", config.allowedIps, isCidr) ??
    (isIntegerInRange(config.mtu, 576, 9000) ? null : "mtu must be between 576 and 9000") ??
    (isIntegerInRange(config.keepalive, 0, 65535) ? null : "keepalive must be between 0 and 65535")
  );
}

function isSecureBaseUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.username || url.password || url.search || url.hash) return false;
  if (url.pathname !== "/" && url.pathname !== "") return false;
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

export function validateMonitorConfig(config: MonitorConfig): string | null {
  return (
    validateString("baseUrl", config.baseUrl, isSecureBaseUrl) ??
    validateString("apiKey", config.apiKey, (v) => API_KEY.test(v)) ??
    (isIntegerInRange(config.connectedIntervalSeconds, 5, 3600)
      ? null
      : "connectedIntervalSeconds must be between 5 and 3600")
  );
}
