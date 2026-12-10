import { StyleSheet, Text, View } from "react-native";
import ReAnimated from "react-native-reanimated";
import { flagEmoji } from "../lib/format";
import { colors } from "../lib/theme";

export function FlagChip({ countryCode }: { countryCode: string }) {
  return (
    <View style={styles.chip} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={styles.flag}>{flagEmoji(countryCode)}</Text>
    </View>
  );
}

export function ConfigGlyph({ active }: { active: boolean }) {
  const tint = active ? colors.success : colors.gold;
  return (
    <View style={[styles.chip, active && styles.chipActive]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.page, { borderColor: tint }]}>
        <View style={[styles.line, { backgroundColor: tint, width: 7 }]} />
        <View style={[styles.line, { backgroundColor: tint, width: 5 }]} />
      </View>
    </View>
  );
}

export function Chevron({ open }: { open: boolean }) {
  return (
    <ReAnimated.View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }], transitionProperty: "transform", transitionDuration: 320 }}>
      <View style={styles.chevron} />
    </ReAnimated.View>
  );
}

export function TrashIcon({ color }: { color: string }) {
  return (
    <View style={styles.trash}>
      <View style={[styles.lid, { backgroundColor: color }]} />
      <View style={[styles.can, { borderColor: color }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    backgroundColor: "rgba(255,255,255,0.05)",
  },
  chipActive: { borderColor: "rgba(138,191,138,0.3)", backgroundColor: "rgba(138,191,138,0.1)" },
  flag: { fontSize: 18, lineHeight: 22 },
  page: { width: 12, height: 15, borderWidth: 1.5, borderRadius: 2.5, justifyContent: "center", paddingLeft: 1.5, gap: 2 },
  line: { height: 1.5, borderRadius: 1 },
  chevron: { width: 9, height: 9, marginTop: -4, borderRightWidth: 1.8, borderBottomWidth: 1.8, borderColor: colors.muted, transform: [{ rotate: "45deg" }] },
  trash: { width: 14, height: 15, alignItems: "center" },
  lid: { width: 14, height: 1.6, borderRadius: 1 },
  can: { width: 10, height: 11, marginTop: 1.6, borderWidth: 1.6, borderTopWidth: 0, borderBottomLeftRadius: 2.5, borderBottomRightRadius: 2.5 },
});
