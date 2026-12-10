import { Alert, StyleSheet, View } from "react-native";
import { colors } from "../lib/theme";
import { useVpn } from "../lib/vpn";
import { CornerButton } from "./CornerButton";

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
    <CornerButton side="left" label="Sign out" onPress={confirm} disabled={vpn.signingOut}>
      <LogOutIcon />
    </CornerButton>
  );
}

const styles = StyleSheet.create({
  icon: { width: 18, height: 16 },
  door: { position: "absolute", left: 0, top: 1, width: 8, height: 14, borderWidth: 1.5, borderRightWidth: 0, borderTopLeftRadius: 2.5, borderBottomLeftRadius: 2.5, borderColor: colors.muted },
  shaft: { position: "absolute", left: 5, top: 7.25, width: 12, height: 1.5, borderRadius: 1, backgroundColor: colors.muted },
  head: { position: "absolute", left: 11, top: 4.5, width: 6, height: 6, borderTopWidth: 1.5, borderRightWidth: 1.5, borderColor: colors.muted, transform: [{ rotate: "45deg" }] },
});
