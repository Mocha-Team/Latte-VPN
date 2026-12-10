import { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import type { Profile } from "../lib/profiles";
import { colors, fonts } from "../lib/theme";
import { useVpn } from "../lib/vpn";
import { ImportSheet } from "./ImportSheet";
import { ScanModal } from "./ScanModal";
import { Row } from "./Row";
import { ConfigGlyph, TrashIcon } from "./Glyphs";
import { Button } from "./ui";

function Endpoint({ value }: { value: string }) {
  const split = value.lastIndexOf(":");
  if (split <= 0) return <>{value}</>;
  return (
    <>
      {value.slice(0, split)}
      <Text style={styles.port}>{value.slice(split)}</Text>
    </>
  );
}

export function ConfigsTab({ busy }: { busy: boolean }) {
  const vpn = useVpn();
  const [importing, setImporting] = useState(false);
  const [scanning, setScanning] = useState(false);

  function confirmRemove(profile: Profile) {
    Alert.alert(`Remove ${profile.name}?`, "The saved config is deleted from this device.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => void vpn.removeProfile(profile.id) },
    ]);
  }

  return (
    <View style={styles.root}>
      {vpn.profiles.length === 0 ? (
        <Text style={styles.emptyText}>Import a standard WireGuard config to connect with your own server. No account needed.</Text>
      ) : (
        <View style={styles.list}>
          {vpn.profiles.map((profile, index) => {
            const selected = vpn.selection?.source === "profile" && vpn.selection.id === profile.id;
            const active = vpn.state.connected && vpn.state.source === "profile" && vpn.state.profileId === profile.id;
            return (
              <Row
                key={profile.id}
                index={index}
                selected={selected}
                active={active}
                disabled={busy}
                onPress={() => vpn.select({ source: "profile", id: profile.id })}
                onLongPress={() => confirmRemove(profile)}
                lead={<ConfigGlyph active={active} />}
                title={profile.name}
                detail={<Endpoint value={profile.endpoint} />}
                accessibilityLabel={`${profile.name}${active ? ", connected" : ""}${selected ? ", selected" : ""}`}
                trailing={
                  <Pressable
                    onPress={() => confirmRemove(profile)}
                    disabled={busy}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${profile.name}`}
                    style={({ pressed }) => [styles.remove, pressed && styles.removePressed]}
                  >
                    <TrashIcon color={colors.muted} />
                  </Pressable>
                }
              />
            );
          })}
        </View>
      )}

      <View style={styles.actions}>
        <Button label="Scan QR code" onPress={() => setScanning(true)} />
        <Button label="Import config" variant="ghost" onPress={() => setImporting(true)} />
      </View>

      <ImportSheet visible={importing} onClose={() => setImporting(false)} />
      <ScanModal visible={scanning} onClose={() => setScanning(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 18 },
  list: { gap: 6 },
  actions: { gap: 10 },
  port: { color: colors.dim },
  remove: { width: 36, height: 36, marginRight: 8, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  removePressed: { backgroundColor: "rgba(212,124,107,0.12)" },
  emptyText: { fontFamily: fonts.ui, fontSize: 14, lineHeight: 21, color: colors.muted, textAlign: "center", paddingHorizontal: 12, paddingVertical: 16 },
});
