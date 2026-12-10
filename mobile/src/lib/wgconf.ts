import { isIp, validateTunnelConfig, type TunnelConfig } from "../../modules/latte-wireguard/src/validation";

const DEFAULT_DNS = ["1.1.1.1", "1.0.0.1"];
const DEFAULT_MTU = 1420;
const HOOKS = ["preup", "postup", "predown", "postdown"];
const IGNORED = ["listenport", "saveconfig"];
const INTERFACE_KEYS = ["privatekey", "address", "dns", "mtu"];
const PEER_KEYS = ["publickey", "presharedkey", "endpoint", "allowedips", "persistentkeepalive"];

type Fields = Record<string, string[]>;

function splitList(values: string[] | undefined): string[] {
  return (values ?? []).flatMap((value) => value.split(",")).map((part) => part.trim()).filter(Boolean);
}

function withPrefix(entry: string): string {
  if (entry.includes("/")) return entry;
  return `${entry}${entry.includes(":") ? "/128" : "/32"}`;
}

function last(label: string, values: string[] | undefined): string {
  const value = values?.[values.length - 1];
  if (!value) throw new Error(`${label} is missing`);
  return value;
}

function readInteger(label: string, values: string[] | undefined, fallback: number): number {
  if (!values?.length) return fallback;
  const raw = last(label, values);
  if (label === "PersistentKeepalive" && raw.toLowerCase() === "off") return 0;
  if (!/^\d+$/.test(raw)) throw new Error(`${label} must be a number`);
  return Number(raw);
}

function pickAddress(values: string[] | undefined): string {
  const entries = splitList(values);
  if (entries.length === 0) throw new Error("Address is missing");
  return withPrefix(entries.find((entry) => !entry.includes(":")) ?? entries[0]);
}

function collect(text: string): { iface: Fields; peer: Fields } {
  const iface: Fields = {};
  const peer: Fields = {};
  let target: Fields | null = null;
  let allowed = INTERFACE_KEYS;
  let seenInterface = false;
  let seenPeer = false;

  for (const rawLine of text.split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/[#;].*$/, "").trim();
    if (!line) continue;

    const header = /^\[(.+)\]$/.exec(line);
    if (header) {
      const name = header[1].trim().toLowerCase();
      if (name === "interface") {
        if (seenInterface) throw new Error("Only one [Interface] section is allowed");
        seenInterface = true;
        target = iface;
        allowed = INTERFACE_KEYS;
      } else if (name === "peer") {
        if (seenPeer) throw new Error("Only one peer is supported");
        seenPeer = true;
        target = peer;
        allowed = PEER_KEYS;
      } else {
        throw new Error(`Unknown section [${header[1].trim()}]`);
      }
      continue;
    }

    const equals = line.indexOf("=");
    if (equals < 0 || !target) throw new Error(`Cannot read line: ${line.slice(0, 40)}`);
    const name = line.slice(0, equals).trim();
    const key = name.toLowerCase();

    if (HOOKS.includes(key)) throw new Error("PreUp, PostUp, PreDown and PostDown scripts are not supported");
    if (IGNORED.includes(key)) continue;
    if (!allowed.includes(key)) throw new Error(`Unsupported setting ${name}`);
    (target[key] ??= []).push(line.slice(equals + 1).trim());
  }

  if (!seenInterface) throw new Error("[Interface] section is missing");
  if (!seenPeer) throw new Error("[Peer] section is missing");
  return { iface, peer };
}

export function parseWgConfig(text: string): TunnelConfig {
  const { iface, peer } = collect(text);
  const dns = splitList(iface.dns).filter(isIp);

  const config: TunnelConfig = {
    privateKey: last("PrivateKey", iface.privatekey),
    address: pickAddress(iface.address),
    dns: dns.length > 0 ? dns : DEFAULT_DNS,
    mtu: readInteger("MTU", iface.mtu, DEFAULT_MTU),
    serverPublicKey: last("PublicKey", peer.publickey),
    endpoint: last("Endpoint", peer.endpoint),
    allowedIps: splitList(peer.allowedips).map(withPrefix),
    keepalive: readInteger("PersistentKeepalive", peer.persistentkeepalive, 0),
  };
  if (peer.presharedkey) config.presharedKey = last("PresharedKey", peer.presharedkey);
  if (config.allowedIps.length === 0) throw new Error("AllowedIPs is missing");

  const problem = validateTunnelConfig(config);
  if (problem) throw new Error(problem);
  return config;
}
