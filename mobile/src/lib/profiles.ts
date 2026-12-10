import type { TunnelConfig } from "../../modules/latte-wireguard/src/validation";
import { secureStore, type SecureStoreLike } from "./deviceStore";
import { parseWgConfig } from "./wgconf";

const INDEX_KEY = "latte-vpn-profiles";
const ACTIVE_KEY = "latte-vpn-active-profile";
const configKey = (id: string) => `latte-vpn-profile-${id}`;

export const MAX_PROFILES = 50;
const MAX_NAME_LENGTH = 40;

export type Profile = { id: string; name: string; endpoint: string };

function randomId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function hostOf(endpoint: string): string {
  return endpoint.slice(0, endpoint.lastIndexOf(":")).replace(/^\[|\]$/g, "");
}

export function createProfileStore(store: SecureStoreLike, newId: () => string = randomId) {
  async function list(): Promise<Profile[]> {
    const raw = await store.getItemAsync(INDEX_KEY);
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((item): item is Profile => !!item?.id && !!item?.name) : [];
    } catch {
      return [];
    }
  }

  return {
    list,

    async add(text: string, name: string): Promise<Profile> {
      const config = parseWgConfig(text);
      const profiles = await list();
      if (profiles.length >= MAX_PROFILES) throw new Error(`You can keep up to ${MAX_PROFILES} configs`);
      const profile: Profile = {
        id: newId(),
        name: Array.from(name.trim() || hostOf(config.endpoint)).slice(0, MAX_NAME_LENGTH).join(""),
        endpoint: config.endpoint,
      };
      await store.setItemAsync(configKey(profile.id), text);
      try {
        await store.setItemAsync(INDEX_KEY, JSON.stringify([...profiles, profile]));
      } catch (error) {
        await store.deleteItemAsync(configKey(profile.id)).catch(() => undefined);
        throw error;
      }
      return profile;
    },

    async remove(id: string): Promise<void> {
      const profiles = await list();
      await store.setItemAsync(INDEX_KEY, JSON.stringify(profiles.filter((profile) => profile.id !== id)));
      await store.deleteItemAsync(configKey(id));
    },

    async getConfig(id: string): Promise<TunnelConfig> {
      const text = await store.getItemAsync(configKey(id));
      if (!text) throw new Error("This config is no longer saved");
      return parseWgConfig(text);
    },

    getActive: () => store.getItemAsync(ACTIVE_KEY),

    setActive: (id: string | null) => (id ? store.setItemAsync(ACTIVE_KEY, id) : store.deleteItemAsync(ACTIVE_KEY)),
  };
}

export type ProfileStore = ReturnType<typeof createProfileStore>;

export const profileStore = createProfileStore(secureStore);
