import { Alert, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../lib/theme";
import { useVpn } from "../lib/vpn";

function LogOutIcon() {
  return (
    <View style={styles.icon} pointerEvents="none">
      <View style={styles.door} />
      <View style={styles.shaft} />
      <View style={styles.head} />
    </View>
  );
}

export function SignOutButton() {
  const vpn = useVpn();
  const insets = useSafeAreaInsets();

  function confirm() {
    const message = vpn.state.source === "profile"
      ? "This device will be removed from your account. Your imported config stays connected."
      : "The VPN will be turned off and this device will be removed from your account.";
    Alert.alert("Sign out?", message, [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => void vpn.signOut() },
    ]);
  }

  return (
    <Pressable
      onPress={confirm}
      disabled={vpn.signingOut}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Sign out"
      style={({ pressed }) => [styles.button, { top: insets.top + 10 }, (pressed || vpn.signingOut) && styles.dim]}
    >
      <LogOutIcon />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    position: "absolute",
    right: 16,
    zIndex: 10,
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    backgroundColor: "rgba(255,255,255,0.05)",
  },
  dim: { opacity: 0.5 },
  icon: { width: 18, height: 16 },
  door: { position: "absolute", left: 0, top: 1, width: 8, height: 14, borderWidth: 1.5, borderRightWidth: 0, borderTopLeftRadius: 2.5, borderBottomLeftRadius: 2.5, borderColor: colors.muted },
  shaft: { position: "absolute", left: 5, top: 7.25, width: 12, height: 1.5, borderRadius: 1, backgroundColor: colors.muted },
  head: { position: "absolute", left: 11, top: 4.5, width: 6, height: 6, borderTopWidth: 1.5, borderRightWidth: 1.5, borderColor: colors.muted, transform: [{ rotate: "45deg" }] },
});
