import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApplyUpdate,
  Connect,
  ConnectProfile,
  DeleteProfile,
  Disconnect,
  ImportProfile,
  InstallHelper,
  Locations,
  Ping,
  Profiles,
  PublicIP,
  SignIn,
  SignOut,
  Status as FetchStatus,
  Usage as FetchUsage,
} from "../wailsjs/go/main/App";
import { friendlyError, onEvent, parseError, type BlockedEvent, type HelperEvent, type Location, type Profile, type Status, type UpdateInfo, type Usage } from "./lib";
import type { NoticeTone } from "./components/Toasts";

export type Pending = "connecting" | "switching" | "disconnecting" | null;

export function useVpn(notify: (text: string, tone?: NoticeTone) => void) {
  const [status, setStatus] = useState<Status | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [blocked, setBlocked] = useState<BlockedEvent | null>(null);
  const [helper, setHelper] = useState<HelperEvent | null>(null);
  const [locations, setLocations] = useState<Location[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [selectedProfileId, setSelectedProfileId] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [statusFailed, setStatusFailed] = useState(false);
  const [helperMissing, setHelperMissing] = useState(false);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [updating, setUpdating] = useState(false);
  const [originIp, setOriginIp] = useState<string | null>(null);
  const [exitIp, setExitIp] = useState<string | null>(null);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const actionBusy = useRef(false);

  const report = useCallback((err: unknown) => notify(friendlyError(parseError(err)), "error"), [notify]);

  const refreshUsage = useCallback(() => FetchUsage().then(setUsage).catch(() => undefined), []);

  const refreshLocations = useCallback(() => Locations().then(setLocations).catch(report), [report]);

  const refreshProfiles = useCallback(() => Profiles().then((list) => setProfiles(list ?? [])).catch(report), [report]);

  const loadStatus = useCallback(() => {
    setStatusFailed(false);
    FetchStatus().then(setStatus).catch(() => setStatusFailed(true));
  }, []);

  useEffect(() => {
    loadStatus();
    void refreshProfiles();
    const stops = [
      onEvent("vpn:status", setStatus),
      onEvent("vpn:usage", (next) => {
        setUsage(next);
        if (!next.blocked) setBlocked(null);
      }),
      onEvent("vpn:blocked", (next) => {
        setUsage(next);
        setBlocked(next);
      }),
      onEvent("vpn:helper", setHelper),
      onEvent("vpn:error", (e) => notify(friendlyError(e), "error")),
      onEvent("vpn:update", setUpdate),
    ];
    return () => stops.forEach((stop) => stop());
  }, [notify, loadStatus, refreshProfiles]);

  const signedIn = status?.signedIn ?? false;

  useEffect(() => {
    if (!signedIn) return;
    void refreshUsage();
    void refreshLocations();
  }, [signedIn, refreshUsage, refreshLocations]);

  const connectedNow = status?.connected ?? false;
  const tunnelKey = status?.kind === "profile" ? status.profileId : status?.locationId;

  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    setExitIp(null);
    (async () => {
      for (let attempt = 0; attempt < 4 && !cancelled; attempt++) {
        if (attempt > 0) await new Promise((resolve) => window.setTimeout(resolve, 1200));
        const ip = await PublicIP().catch(() => "");
        if (cancelled || !ip) continue;
        if (!connectedNow) return setOriginIp(ip);
        if (ip !== originIp || originIp === null) return setExitIp(ip);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [signedIn, connectedNow, tunnelKey]);

  useEffect(() => {
    setPingMs(null);
    if (!connectedNow || status?.kind === "profile") return;
    let cancelled = false;
    const measure = () => {
      Ping()
        .then((ms) => !cancelled && setPingMs(ms))
        .catch(() => undefined);
    };
    const first = window.setTimeout(measure, 1500);
    const repeat = window.setInterval(measure, 10000);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(repeat);
    };
  }, [connectedNow, tunnelKey, status?.kind]);

  useEffect(() => {
    if (status?.locationId) setSelectedId(status.locationId);
  }, [status?.locationId]);

  useEffect(() => {
    if (status?.profileId) setSelectedProfileId(status.profileId);
  }, [status?.profileId]);

  useEffect(() => {
    const online = locations.filter((l) => l.online);
    if (online.length === 1) setSelectedId((current) => current || online[0].id);
  }, [locations]);

  useEffect(() => {
    setSelectedProfileId((current) => (profiles.some((p) => p.id === current) ? current : profiles.length === 1 ? profiles[0].id : ""));
  }, [profiles]);

  const helperReady = (status?.helperInstalled ?? false) || helper?.state === "done";

  useEffect(() => {
    if (helperReady) setHelperMissing(false);
  }, [helperReady]);

  const helperOutdated = status?.helperOutdated ?? false;
  const needsHelper = helperOutdated || (!helperReady && (helperMissing || status?.helperInstalled === false));

  const resetsAt = usage?.blocked ? usage.resetsAt : null;

  useEffect(() => {
    if (!resetsAt) return;
    const wait = Math.min(Math.max(new Date(resetsAt).getTime() - Date.now(), 0) + 1000, 2 ** 31 - 1);
    const timer = window.setTimeout(() => void refreshUsage(), wait);
    return () => window.clearTimeout(timer);
  }, [resetsAt, refreshUsage]);

  const run = useCallback(
    async (kind: Pending, action: () => Promise<unknown>, onError?: (code: string) => void) => {
      if (actionBusy.current) return;
      actionBusy.current = true;
      setPending(kind);
      try {
        await action();
      } catch (err) {
        report(err);
        onError?.(parseError(err).code);
      } finally {
        actionBusy.current = false;
        setPending(null);
      }
    },
    [report],
  );

  const connectKind = status?.connected ? "switching" : "connecting";

  const connect = useCallback(
    (nodeId: string) => {
      setSelectedId(nodeId);
      return run(connectKind, () => Connect(nodeId), (code) => {
        if (code === "blocked") void refreshUsage();
        if (code === "helper_missing") setHelperMissing(true);
        if (code === "helper_outdated") loadStatus();
      });
    },
    [run, connectKind, refreshUsage, loadStatus],
  );

  const connectProfile = useCallback(
    (id: string) => {
      setSelectedProfileId(id);
      return run(connectKind, () => ConnectProfile(id), (code) => {
        if (code === "helper_missing") setHelperMissing(true);
        if (code === "helper_outdated") loadStatus();
      });
    },
    [run, connectKind, loadStatus],
  );

  const disconnect = useCallback(() => run("disconnecting", () => Disconnect()), [run]);

  const signIn = useCallback(async (apiKey: string) => {
    await SignIn(apiKey);
    setStatus(await FetchStatus());
  }, []);

  const signOut = useCallback(async () => {
    try {
      await SignOut();
    } catch (err) {
      report(err);
      return;
    }
    setUsage(null);
    setBlocked(null);
    setLocations([]);
    setSelectedId("");
    loadStatus();
  }, [report, loadStatus]);

  const importProfile = useCallback(
    async (name: string, text: string) => {
      const profile = await ImportProfile(name, text);
      await refreshProfiles();
      setSelectedProfileId(profile.id);
    },
    [refreshProfiles],
  );

  const deleteProfile = useCallback(
    async (id: string) => {
      try {
        await DeleteProfile(id);
      } catch (err) {
        report(err);
      }
      await refreshProfiles();
      loadStatus();
    },
    [report, refreshProfiles, loadStatus],
  );

  const applyUpdate = useCallback(async () => {
    if (actionBusy.current) return;
    actionBusy.current = true;
    setUpdating(true);
    try {
      if (status?.connected) await Disconnect();
      await ApplyUpdate();
    } catch (err) {
      report(err);
    } finally {
      actionBusy.current = false;
      setUpdating(false);
    }
  }, [status?.connected, report]);

  const dismissUpdate = useCallback(() => setUpdate(null), []);

  const installHelper = useCallback(() => InstallHelper(), []);

  return {
    status,
    originIp,
    exitIp,
    pingMs,
    statusFailed,
    loadStatus,
    needsHelper,
    helperOutdated,
    update,
    updating,
    applyUpdate,
    dismissUpdate,
    usage,
    blocked,
    helper,
    locations,
    profiles,
    selectedId,
    setSelectedId,
    selectedProfileId,
    setSelectedProfileId,
    pending,
    signIn,
    signOut,
    connect,
    connectProfile,
    disconnect,
    importProfile,
    deleteProfile,
    installHelper,
    refreshLocations,
  };
}
