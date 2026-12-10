import { useEffect, useState, type ReactNode } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, fonts, radius } from "../lib/theme";
import { fluid, RiseIn } from "./Motion";

export function Row({ index, selected, active, disabled, onPress, onLongPress, lead, title, detail, accessibilityLabel, trailing }: {
  index: number;
  selected: boolean;
  active: boolean;
  disabled?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  lead: ReactNode;
  title: string;
  detail?: ReactNode;
  accessibilityLabel: string;
  trailing?: ReactNode;
}) {
  const dot = useState(() => new Animated.Value(selected ? 1 : 0))[0];

  useEffect(() => {
    Animated.timing(dot, { toValue: selected ? 1 : 0, duration: 320, easing: fluid, useNativeDriver: true }).start();
  }, [dot, selected]);

  return (
    <RiseIn delay={Math.min(index, 10) * 40} distance={6}>
      <View style={[styles.row, active ? styles.active : selected ? styles.selected : styles.idle]}>
        {active ? <View pointerEvents="none" style={styles.edge} /> : null}
        <Pressable
          onPress={onPress}
          onLongPress={onLongPress}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          accessibilityState={{ disabled: !!disabled, selected }}
          style={({ pressed }) => [styles.main, disabled && styles.disabled, pressed && styles.pressed]}
        >
          <View style={[styles.radio, selected && styles.radioSelected]}>
            <Animated.View style={[styles.radioDot, { transform: [{ scale: dot }] }]} />
          </View>
          {lead}
          <View style={styles.text}>
            <Text style={styles.title} numberOfLines={1}>{title}</Text>
            {detail ? <Text style={styles.detail} numberOfLines={1}>{detail}</Text> : null}
          </View>
        </Pressable>
        {trailing}
      </View>
    </RiseIn>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", borderRadius: radius.medium, borderWidth: 1, overflow: "hidden" },
  idle: { borderColor: "rgba(255,255,255,0.04)", backgroundColor: "rgba(255,255,255,0.015)" },
  selected: { borderColor: "rgba(201,168,108,0.3)", backgroundColor: "rgba(201,168,108,0.07)" },
  active: { borderColor: "rgba(138,191,138,0.3)", backgroundColor: "rgba(138,191,138,0.07)", boxShadow: "0 0 24px rgba(138,191,138,0.08)" },
  edge: { position: "absolute", left: 0, top: 12, bottom: 12, width: 3, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: colors.success, boxShadow: "0 0 12px rgba(138,191,138,0.8)" },
  main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 12, paddingLeft: 14, paddingRight: 12 },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.borderVisible, alignItems: "center", justifyContent: "center" },
  radioSelected: { borderColor: colors.gold },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gold },
  text: { flex: 1, gap: 3 },
  title: { fontFamily: fonts.uiMedium, fontSize: 16, color: colors.text },
  detail: { fontFamily: fonts.mono, fontSize: 11, color: colors.muted },
});
