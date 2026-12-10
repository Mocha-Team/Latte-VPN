import { CameraView, useCameraPermissions } from "expo-camera";
import { useState } from "react";
import { Modal, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, fonts, radius, spacing } from "../lib/theme";
import { useVpn } from "../lib/vpn";
import { Button } from "./ui";

export function ScanModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { addProfile } = useVpn();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function close() {
    setError("");
    onClose();
  }

  async function onScanned(data: string) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await addProfile(data, "");
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save this config");
      setTimeout(() => setSaving(false), 1500);
      return;
    }
    setSaving(false);
  }

  const granted = permission?.granted === true;

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={close}>
      <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <Text style={styles.title} accessibilityRole="header">Scan config QR code</Text>
        <View style={styles.frame}>
          {granted ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={({ data }) => void onScanned(data)}
            />
          ) : (
            <View style={styles.denied}>
              <Text style={styles.hint}>
                {permission?.canAskAgain === false
                  ? "Camera access is turned off. Enable it for Latte VPN in system settings."
                  : "Camera access is needed to scan a QR code."}
              </Text>
              {permission?.canAskAgain === false ? null : (
                <Button label="Allow camera" onPress={() => void requestPermission()} />
              )}
            </View>
          )}
        </View>
        {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : <Text style={styles.hint}>Point the camera at a WireGuard config QR code.</Text>}
        <Button label="Cancel" variant="ghost" onPress={close} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.screen, gap: 16 },
  title: { fontFamily: fonts.uiSemiBold, fontSize: 20, color: colors.text },
  frame: { flex: 1, borderRadius: 28, overflow: "hidden", borderWidth: 1, borderColor: colors.borderVisible, backgroundColor: colors.surface },
  denied: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  hint: { fontFamily: fonts.ui, fontSize: 14, lineHeight: 21, color: colors.muted, textAlign: "center" },
  error: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 18, color: colors.dangerText, textAlign: "center", borderRadius: radius.medium },
});
