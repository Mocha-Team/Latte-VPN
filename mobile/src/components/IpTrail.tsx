import { useEffect, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { colors, fonts } from "../lib/theme";
import { fluid, RiseIn, useLoop } from "./Motion";

const LINE_WIDTH = 48;

function IpText({ ip, gold }: { ip: string | null; gold: boolean }) {
  return (
    <RiseIn key={ip ?? "none"} distance={4}>
      <Text style={[styles.ip, gold && styles.gold]}>{ip ?? "..."}</Text>
    </RiseIn>
  );
}

export function IpTrail({ origin, exit }: { origin: string | null; exit: string | null }) {
  const draw = useState(() => new Animated.Value(0))[0];
  const travel = useLoop(1800, true);

  useEffect(() => {
    Animated.timing(draw, { toValue: 1, duration: 700, easing: fluid, useNativeDriver: true }).start();
  }, [draw]);

  return (
    <View style={styles.row} accessible accessibilityLabel={`Your address ${origin ?? "unknown"}, visible as ${exit ?? "unknown"}`}>
      <IpText ip={origin} gold={false} />
      <View style={styles.track}>
        <View style={styles.base} />
        <Animated.View style={[styles.base, styles.fill, { transformOrigin: "left", transform: [{ scaleX: draw }] }]} />
        <Animated.View
          style={[
            styles.packet,
            {
              opacity: travel.interpolate({ inputRange: [0, 0.2, 0.8, 1], outputRange: [0, 1, 1, 0] }),
              transform: [{ translateX: travel.interpolate({ inputRange: [0, 1], outputRange: [-4, LINE_WIDTH] }) }],
            },
          ]}
        />
      </View>
      <IpText ip={exit} gold />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, height: 16, marginTop: 8 },
  ip: { fontFamily: fonts.mono, fontSize: 11, color: colors.muted },
  gold: { color: colors.goldBright },
  track: { width: LINE_WIDTH, height: 3, justifyContent: "center" },
  base: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: colors.borderVisible },
  fill: { backgroundColor: colors.gold },
  packet: { position: "absolute", left: 0, top: 0, width: 3, height: 3, borderRadius: 2, backgroundColor: colors.goldBright },
});
