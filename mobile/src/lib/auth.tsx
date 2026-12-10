import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createApi, DEFAULT_BASE_URL } from "./api";
import { createDeviceStore, deviceStore, secureStore, type SecureStoreLike } from "./deviceStore";

export const API_KEY_NAME = "latte-vpn-api-key";
const SETUP_NAME = "latte-vpn-setup";

type AuthActionDeps = {
  store: SecureStoreLike;
  devices: ReturnType<typeof createDeviceStore>;
  validate: (key: string) => Promise<void>;
};

export function createAuthActions({ store, devices, validate }: AuthActionDeps) {
  return {
    load: () => store.getItemAsync(API_KEY_NAME),
    async signIn(key: string) {
      await validate(key);
      const previous = await store.getItemAsync(API_KEY_NAME);
      if (previous !== key) await devices.clearDeviceState();
      await store.setItemAsync(API_KEY_NAME, key);
    },
    async signOut() {
      try {
        await devices.clearDeviceState();
      } finally {
        await store.deleteItemAsync(API_KEY_NAME);
      }
    },
  };
}

const actions = createAuthActions({
  store: secureStore,
  devices: deviceStore,
  validate: async (key) => {
    await createApi({ baseUrl: DEFAULT_BASE_URL, getKey: () => key }).getUsage();
  },
});

type AuthValue = {
  ready: boolean;
  apiKey: string | null;
  setupDone: boolean;
  finishSetup: () => void;
  signIn: (key: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [setupDone, setSetupDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([actions.load().catch(() => null), secureStore.getItemAsync(SETUP_NAME).catch(() => null)]).then(([stored, setup]) => {
      if (cancelled) return;
      setApiKey(stored);
      setSetupDone(setup === "done" || stored !== null);
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(async (key: string) => {
    await actions.signIn(key);
    setApiKey(key);
  }, []);

  const finishSetup = useCallback(() => {
    setSetupDone(true);
    secureStore.setItemAsync(SETUP_NAME, "done").catch(() => undefined);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await actions.signOut();
    } finally {
      setApiKey(null);
    }
  }, []);

  const value = useMemo(() => ({ ready, apiKey, setupDone, finishSetup, signIn, signOut }), [ready, apiKey, setupDone, finishSetup, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
