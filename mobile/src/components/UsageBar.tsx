import { useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import type { Usage } from "../lib/api";
import { formatBytes, formatReset } from "../lib/format";
import { colors, fonts, radius } from "../lib/theme";
import { useLoop } from "./Motion";
import { Label } from "./ui";

function Sheen() {
  const [width, setWidth] = useState(0);
  const sweep = useLoop(2200, width > 0);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 ? (
        <Animated.View style={[styles.sheen, { width: width * 0.4, transform: [{ translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: [-width * 0.4, width] }) }] }]} />
      ) : null}
    </View>
  );
}

export function UsageBar({ usage, live }: { usage: Usage; live: boolean }) {
  const { usedBytes, limitBytes, resetsAt, blocked } = usage;
  const ratio = limitBytes === null ? 0 : limitBytes === 0 ? 1 : Math.min(usedBytes / limitBytes, 1);
  const summary = limitBytes === null ? `${formatBytes(usedBytes)} used` : `${formatBytes(usedBytes)} / ${formatBytes(limitBytes)}`;
  const reset = formatReset(resetsAt);
  const footnote = limitBytes === null ? "No weekly limit on your plan." : reset ? `Resets ${reset}.` : "";

  return (
    <View style={styles.shell} accessible accessibilityLabel={`Weekly data, ${summary}${reset ? `, resets ${reset}` : ""}`}>
      <View style={styles.core}>
        <View style={styles.header}>
          <Label>This week</Label>
          <Text style={[styles.amount, blocked && { color: colors.danger }]}>{summary}</Text>
        </View>
        {limitBytes !== null ? (
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${ratio * 100}%`, backgroundColor: blocked ? colors.danger : colors.gold }]}>
              {live && !blocked ? <Sheen /> : null}
            </View>
          </View>
        ) : null}
        {footnote ? <Text style={styles.footnote}>{footnote}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { borderRadius: radius.large, padding: 4, backgroundColor: colors.elevated, borderWidth: 1, borderColor: colors.border },
  core: { borderRadius: radius.medium, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, paddingVertical: 14 },
  header: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
  amount: { fontFamily: fonts.mono, fontSize: 12, color: colors.text },
  track: { height: 6, marginTop: 12, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.05)", overflow: "hidden" },
  fill: { height: "100%", borderRadius: 3, overflow: "hidden" },
  sheen: { height: "100%", backgroundColor: "rgba(255,255,255,0.35)", borderRadius: 3 },
  footnote: { fontFamily: fonts.mono, fontSize: 11, color: colors.dim, marginTop: 10 },
});
