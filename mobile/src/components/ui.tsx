import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, fonts, radius } from "../lib/theme";
import { fluid } from "./Motion";

export function Screen({ children }: { children: ReactNode }) {
  return <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>{children}</SafeAreaView>;
}

export function Label({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.label, style]}>{children}</Text>;
}

export function Button({ label, onPress, variant = "gold", loading, disabled, style, trailing }: {
  label: string;
  onPress: () => void;
  variant?: "gold" | "ghost";
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  trailing?: ReactNode;
}) {
  const gold = variant === "gold";
  const inactive = !!(disabled || loading);
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: !!loading }}
      style={({ pressed }) => [styles.button, gold ? styles.gold : styles.ghost, trailing ? styles.withTrailing : null, style, inactive && styles.inactive, pressed && styles.pressed]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={gold ? colors.onGold : colors.text} />
      ) : (
        <Text style={[styles.buttonLabel, { color: gold ? colors.onGold : colors.text }]}>{label}</Text>
      )}
      {trailing}
    </Pressable>
  );
}

export function TextButton({ label, onPress, disabled, danger }: { label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={10}
      accessibilityRole="button"
      style={({ pressed }) => [disabled && styles.inactive, pressed && styles.linkPressed]}
    >
      <Text style={[styles.link, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  );
}

export function Notice({ text, tone }: { text: string; tone: "gold" | "danger" }) {
  return (
    <View style={[styles.notice, tone === "danger" ? styles.noticeDanger : styles.noticeGold]}>
      <Text style={[styles.noticeText, tone === "danger" && { color: colors.dangerText }]} accessibilityRole="alert">{text}</Text>
    </View>
  );
}

export function Tabs<T extends string>({ items, value, onChange }: {
  items: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
}) {
  const [width, setWidth] = useState(0);
  const index = Math.max(0, items.findIndex((item) => item.key === value));
  const offset = useState(() => new Animated.Value(index))[0];
  const pillWidth = width > 0 ? (width - 8) / items.length : 0;

  useEffect(() => {
    Animated.timing(offset, { toValue: index, duration: 480, easing: fluid, useNativeDriver: true }).start();
  }, [offset, index]);

  return (
    <View style={styles.tabs} accessibilityRole="tablist" onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {pillWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.pill, { width: pillWidth, transform: [{ translateX: Animated.multiply(offset, pillWidth) }] }]}
        />
      ) : null}
      {items.map((item) => {
        const selected = item.key === value;
        return (
          <Pressable
            key={item.key}
            onPress={() => onChange(item.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={styles.tab}
          >
            <Text style={[styles.tabLabel, selected && styles.tabLabelSelected]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  label: { fontFamily: fonts.mono, fontSize: 10, letterSpacing: 2, textTransform: "uppercase", color: colors.muted },
  button: { height: 50, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", paddingHorizontal: 22 },
  withTrailing: { flexDirection: "row", justifyContent: "space-between", paddingRight: 6 },
  gold: { backgroundColor: colors.gold, shadowColor: colors.gold, shadowOpacity: 0.3, shadowRadius: 12, elevation: 4 },
  ghost: { backgroundColor: "rgba(255,255,255,0.04)", borderWidth: 1, borderColor: "rgba(255,255,255,0.09)" },
  buttonLabel: { fontFamily: fonts.uiSemiBold, fontSize: 15 },
  inactive: { opacity: 0.4 },
  pressed: { transform: [{ scale: 0.98 }] },
  link: { fontFamily: fonts.mono, fontSize: 12, color: colors.muted },
  linkPressed: { opacity: 0.6 },
  notice: { borderRadius: radius.medium, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  noticeGold: { borderColor: "rgba(201,168,108,0.2)", backgroundColor: "rgba(201,168,108,0.06)" },
  noticeDanger: { borderColor: "rgba(212,124,107,0.25)", backgroundColor: "rgba(212,124,107,0.07)" },
  noticeText: { fontFamily: fonts.ui, fontSize: 14, lineHeight: 20, color: colors.text },
  tabs: { flexDirection: "row", padding: 4, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  pill: {
    position: "absolute",
    top: 4,
    bottom: 4,
    left: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: "rgba(201,168,108,0.2)",
    backgroundColor: "rgba(201,168,108,0.1)",
  },
  tab: { flex: 1, paddingVertical: 9, alignItems: "center" },
  tabLabel: { fontFamily: fonts.ui, fontSize: 14, color: colors.muted },
  tabLabelSelected: { fontFamily: fonts.uiMedium, color: colors.goldBright },
});
