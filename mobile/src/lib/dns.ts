import { secureStore, type SecureStoreLike } from "./deviceStore";
import { isIp } from "../../modules/latte-wireguard/src/validation";

const DNS_KEY = "latte-vpn-custom-dns";

export function parseDns(text: string): string[] | null {
  const servers = text.split(/[\s,]+/).filter(Boolean);
  return servers.every(isIp) ? servers : null;
}

export function createDnsStore(store: SecureStoreLike) {
  return {
    async get(): Promise<string[]> {
      return parseDns((await store.getItemAsync(DNS_KEY)) ?? "") ?? [];
    },
    async save(servers: string[]): Promise<void> {
      if (servers.length === 0) await store.deleteItemAsync(DNS_KEY);
      else await store.setItemAsync(DNS_KEY, servers.join(", "));
    },
  };
}

export const dnsStore = createDnsStore(secureStore);
