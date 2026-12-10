import * as SecureStore from "expo-secure-store";

const DEVICE_KEY_NAME = "latte-vpn-device-key";
const DEVICE_NAME = "latte-vpn-device";

export type SecureStoreLike = {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
};

export type StoredDevice = {
  privateKey: string;
  publicKey: string;
  deviceId: string;
  name: string;
  locationId: string | null;
};

type DeviceMeta = Omit<StoredDevice, "privateKey">;

export function createDeviceStore(store: SecureStoreLike) {
  async function clearDeviceState(): Promise<void> {
    try {
      await store.deleteItemAsync(DEVICE_KEY_NAME);
    } finally {
      await store.deleteItemAsync(DEVICE_NAME);
    }
  }

  return {
    async getStoredDevice(): Promise<StoredDevice | null> {
      const [privateKey, raw] = await Promise.all([store.getItemAsync(DEVICE_KEY_NAME), store.getItemAsync(DEVICE_NAME)]);
      if (!privateKey || !raw) return null;
      try {
        const meta = JSON.parse(raw) as DeviceMeta;
        if (!meta.publicKey || !meta.deviceId || !meta.name) return null;
        return { privateKey, ...meta, locationId: meta.locationId ?? null };
      } catch {
        return null;
      }
    },
    async saveDevice({ privateKey, ...meta }: StoredDevice): Promise<void> {
      await store.setItemAsync(DEVICE_NAME, JSON.stringify(meta));
      try {
        await store.setItemAsync(DEVICE_KEY_NAME, privateKey);
      } catch (e) {
        await clearDeviceState().catch(() => undefined);
        throw e;
      }
    },
    clearDeviceState,
  };
}

export const secureStore: SecureStoreLike = {
  getItemAsync: SecureStore.getItemAsync,
  setItemAsync: (key, value) => SecureStore.setItemAsync(key, value),
  deleteItemAsync: SecureStore.deleteItemAsync,
};

export const deviceStore = createDeviceStore(secureStore);
