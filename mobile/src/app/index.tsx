import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { ConfigsTab } from "../components/ConfigsTab";
import { IpTrail } from "../components/IpTrail";
import { LatteTab } from "../components/LatteTab";
import { RiseIn } from "../components/Motion";
import { Orb } from "../components/Orb";
import { UpdateNotice } from "../components/UpdateNotice";
import { SettingsButton } from "../components/SettingsButton";
import { SignOutButton } from "../components/SignOutButton";
import type { OrbMode } from "../components/OrbGlobe";
import { Notice, Screen, Tabs, TextButton } from "../components/ui";
import { Welcome } from "../components/Welcome";
import { messageFor } from "../lib/api";
import { useAuth } from "../lib/auth";
import { flagEmoji, formatReset } from "../lib/format";
import { colors, fonts, spacing } from "../lib/theme";
import { useVpn, VpnProvider, type Selection } from "../lib/vpn";

type Tab = "latte" | "configs";

const TABS: { key: Tab; label: string }[] = [
  { key: "latte", label: "Latte" },
  { key: "configs", label: "My configs" },
];

function same(a: Selection | null, b: Selection | null) {
  return !!a && !!b && a.source === b.source && a.id === b.id;
}

function MainScreen() {
  const vpn = useVpn();
  const { state, usage, capped, selection, active } = vpn;
  const [tab, setTab] = useState<Tab>("latte");
  const [refreshing, setRefreshing] = useState(false);

  const busy = state.connecting || vpn.disconnecting;
  const mode: OrbMode = vpn.disconnecting ? "disconnecting" : state.connecting ? "connecting" : state.connected ? "connected" : "idle";
  const nameOf = (target: Selection | null) =>
    target?.source === "profile" ? vpn.profiles.find((profile) => profile.id === target.id)?.name : vpn.locations.find((location) => location.id === target?.id)?.name;
  const selectedName = nameOf(selection);
  const activeName = nameOf(active);
  const activeCountry = active?.source === "account" ? vpn.locations.find((location) => location.id === active.id)?.countryCode : undefined;
  const switching = state.connected && !!selection && !same(selection, active);
  const targetCapped = capped && selection?.source !== "profile";

  let action: { label: string; run: () => void; disabled: boolean };
  if (busy) action = { label: vpn.disconnecting ? "Disconnecting" : "Connecting", run: () => undefined, disabled: true };
  else if (state.connected && !switching) action = { label: "Disconnect", run: () => void vpn.disconnect(), disabled: false };
  else if (state.connected) action = { label: `Switch to ${selectedName ?? "selection"}`, run: () => void vpn.connectSelected(), disabled: targetCapped };
  else if (!selection) action = { label: tab === "latte" ? "Choose a server" : "Choose a config", run: () => undefined, disabled: true };
  else action = { label: `Connect to ${selectedName ?? "selection"}`, run: () => void vpn.connectSelected(), disabled: targetCapped };

  const reset = usage ? formatReset(usage.resetsAt) : "";
  const resetText = reset ? ` Resets ${reset}.` : "";
  const notice =
    state.error === "disconnect_failed"
      ? messageFor("disconnect_failed")
      : state.error === "vpn_permission_denied"
        ? messageFor("vpn_permission_denied")
        : capped && state.source !== "profile"
          ? `Weekly data limit reached.${state.connected ? " Turning the VPN off." : ` The VPN was turned off.${resetText}`}`
          : null;

  async function pullToRefresh() {
    setRefreshing(true);
    await vpn.refreshAll();
    setRefreshing(false);
  }

  return (
    <Screen>
      {vpn.signedIn ? <SignOutButton /> : null}
      <SettingsButton />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pullToRefresh} colors={[colors.gold]} tintColor={colors.gold} progressBackgroundColor={colors.elevated} />}
      >
        <View style={styles.hero}>
          <Orb
            mode={mode}
            disabled={action.disabled}
            label={action.label}
            onPress={action.run}
            pin={state.connected && activeCountry && activeName ? { countryCode: activeCountry, city: activeName, ping: vpn.pingMs } : null}
          />
          <RiseIn key={mode + (activeName ?? "")} style={styles.heroText}>
            <Text style={styles.headline} numberOfLines={1} accessibilityLiveRegion="polite">
              {mode === "connected" ? (
                <>
                  Connected via {activeCountry ? `${flagEmoji(activeCountry)} ` : ""}
                  <Text style={styles.serif}>{activeName ?? "your tunnel"}</Text>
                </>
              ) : mode === "connecting" ? (
                <>
                  Connecting{selectedName ? " to " : ""}
                  {selectedName ? <Text style={styles.serif}>{selectedName}</Text> : null}
                </>
              ) : mode === "disconnecting" ? (
                "Disconnecting"
              ) : (
                "Pick a place to appear from"
              )}
            </Text>
          </RiseIn>
          {state.connected && !busy && (vpn.originIp || vpn.exitIp) ? (
            <IpTrail origin={vpn.originIp} exit={vpn.exitIp} />
          ) : (
            <Text style={styles.hint} numberOfLines={1}>{busy || action.disabled ? " " : action.label}</Text>
          )}
          {switching && !busy ? (
            <View style={styles.instead}>
              <TextButton label="Disconnect instead" onPress={() => void vpn.disconnect()} />
            </View>
          ) : null}
        </View>

        {notice ? <Notice text={notice} tone="danger" /> : null}
        <UpdateNotice />

        <Tabs items={TABS} value={tab} onChange={setTab} />

        <RiseIn key={tab}>{tab === "latte" ? <LatteTab busy={busy} /> : <ConfigsTab busy={busy} />}</RiseIn>
      </ScrollView>
    </Screen>
  );
}

export default function Index() {
  const { setupDone, apiKey } = useAuth();
  if (!setupDone && apiKey === null) return <Welcome />;
  return (
    <VpnProvider>
      <MainScreen />
    </VpnProvider>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.screen, paddingTop: 28, paddingBottom: 32, gap: 16 },
  hero: { alignItems: "center", paddingBottom: 8 },
  heroText: { alignItems: "center", marginTop: 28 },
  headline: { fontFamily: fonts.uiSemiBold, fontSize: 24, letterSpacing: -0.4, color: colors.text },
  serif: { fontFamily: fonts.serifItalic, color: colors.goldBright },
  hint: { fontFamily: fonts.mono, fontSize: 11, color: colors.dim, marginTop: 8 },
  instead: { marginTop: 6 },
});
