import { router } from "expo-router";
import { StyleSheet, View } from "react-native";
import { colors } from "../lib/theme";
import { CornerButton } from "./CornerButton";

export function SettingsButton() {
  return (
    <CornerButton side="right" label="Settings" onPress={() => router.push("/settings")}>
      <View style={styles.icon} pointerEvents="none">
        <View style={[styles.track, { top: 3 }]} />
        <View style={[styles.knob, { top: 0, left: 9 }]} />
        <View style={[styles.track, { top: 11 }]} />
        <View style={[styles.knob, { top: 8, left: 2 }]} />
      </View>
    </CornerButton>
  );
}

const styles = StyleSheet.create({
  icon: { width: 18, height: 16 },
  track: { position: "absolute", left: 0, width: 18, height: 1.5, borderRadius: 1, backgroundColor: colors.muted },
  knob: { position: "absolute", width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, borderColor: colors.muted, backgroundColor: colors.bg },
});
