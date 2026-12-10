import { useEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import ReAnimated, { runOnJS, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { countryCenter, countryName } from "../lib/countries";
import { flagEmoji } from "../lib/format";
import { colors, fonts } from "../lib/theme";
import { fluid, useLoop } from "./Motion";
import { OrbGlobe, type OrbMode } from "./OrbGlobe";

const SIZE = 132;

export type OrbPin = { countryCode: string; city: string; ping: number | null };

export function Orb({ mode, disabled, label, onPress, pin }: {
  mode: OrbMode;
  disabled: boolean;
  label: string;
  onPress: () => void;
  pin: OrbPin | null;
}) {
  const pinX = useSharedValue(0);
  const pinY = useSharedValue(0);
  const pinShown = useSharedValue(0);
  const [pinReady, setPinReady] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  const tip = useState(() => new Animated.Value(0))[0];
  const target = pin ? countryCenter(pin.countryCode) : null;
  const pinStyle = useAnimatedStyle(() => ({
    opacity: withTiming(pinShown.value, { duration: 500 }),
    transform: [{ translateX: pinX.value }, { translateY: pinY.value }],
  }));

  useAnimatedReaction(
    () => pinShown.value === 1,
    (ready) => runOnJS(setPinReady)(ready),
  );

  useEffect(() => {
    if (!tipOpen) return;
    const timer = setTimeout(() => setTipOpen(false), 4000);
    return () => clearTimeout(timer);
  }, [tipOpen]);

  if (tipOpen && !pinReady) setTipOpen(false);

  useEffect(() => {
    Animated.timing(tip, { toValue: tipOpen && pinReady ? 1 : 0, duration: 300, easing: fluid, useNativeDriver: true }).start();
  }, [tip, tipOpen, pinReady]);

  const connected = mode === "connected";
  const busy = mode === "connecting" || mode === "disconnecting";
  const on = useState(() => new Animated.Value(connected ? 1 : 0))[0];
  const pop = useState(() => new Animated.Value(1))[0];
  const burst = useState(() => new Animated.Value(0))[0];
  const [pulse, setPulse] = useState<"on" | "off" | null>(null);
  const previous = useRef(mode);
  const ring = useLoop(2600, connected);
  const spin = useLoop(1400, busy);
  const breathe = useLoop(3200, connected);

  useEffect(() => {
    Animated.timing(on, { toValue: connected ? 1 : 0, duration: 700, easing: fluid, useNativeDriver: false }).start();
  }, [on, connected]);

  useEffect(() => {
    const was = previous.current;
    previous.current = mode;
    const kind = mode === "connected" && was !== "connected" ? "on" : mode === "idle" && (was === "connected" || was === "disconnecting") ? "off" : null;
    if (!kind) return;
    setPulse(kind);
    burst.setValue(0);
    Animated.parallel([
      Animated.timing(burst, { toValue: 1, duration: kind === "on" ? 900 : 700, easing: fluid, useNativeDriver: true }),
      Animated.sequence(
        kind === "on"
          ? [
              Animated.timing(pop, { toValue: 0.93, duration: 200, easing: fluid, useNativeDriver: true }),
              Animated.spring(pop, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }),
            ]
          : [
              Animated.timing(pop, { toValue: 0.95, duration: 260, easing: fluid, useNativeDriver: true }),
              Animated.timing(pop, { toValue: 1, duration: 340, easing: fluid, useNativeDriver: true }),
            ],
      ),
    ]).start(() => setPulse(null));
  }, [mode, burst, pop]);

  const ringStyle = (offset: number) => {
    const phase = Animated.modulo(Animated.add(ring, offset), 1);
    return {
      opacity: phase.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
      transform: [{ scale: phase.interpolate({ inputRange: [0, 1], outputRange: [1, 1.4] }) }],
    };
  };

  const burstStyle =
    pulse === "on"
      ? {
          borderColor: colors.goldBright,
          opacity: burst.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0] }),
          transform: [{ scale: burst.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.9] }) }],
        }
      : {
          borderColor: "rgba(184,174,161,0.6)",
          opacity: burst.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 0.7, 0] }),
          transform: [{ scale: burst.interpolate({ inputRange: [0, 1], outputRange: [1.35, 0.85] }) }],
        };

  return (
    <View style={styles.root}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.glow,
          {
            opacity: connected ? breathe.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.7, 1, 0.7] }) : 0,
            transform: [{ scale: breathe.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.06, 1] }) }],
          },
        ]}
      />
      {connected ? (
        <>
          <Animated.View pointerEvents="none" style={[styles.ring, ringStyle(0)]} />
          <Animated.View pointerEvents="none" style={[styles.ring, ringStyle(0.5)]} />
        </>
      ) : null}
      {pulse ? <Animated.View pointerEvents="none" style={[styles.burst, burstStyle]} /> : null}
      {busy ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.arc,
            { transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: mode === "disconnecting" ? ["360deg", "0deg"] : ["0deg", "360deg"] }) }] },
          ]}
        />
      ) : null}
      <Animated.View style={[styles.pressable, { transform: [{ scale: pop }] }]}>
        <Pressable
          onPress={onPress}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled, busy }}
          style={({ pressed }) => [styles.fill, pressed && { transform: [{ scale: 0.97 }] }]}
        >
          <Animated.View
            style={[
              styles.core,
              {
                backgroundColor: on.interpolate({ inputRange: [0, 1], outputRange: [colors.surface, "#1c160f"] }),
                borderColor: on.interpolate({ inputRange: [0, 1], outputRange: [colors.borderVisible, "rgba(232,201,138,0.6)"] }),
                opacity: disabled && mode === "idle" ? 0.6 : 1,
              },
            ]}
          >
            <OrbGlobe mode={mode} size={SIZE} target={target} pin={{ x: pinX, y: pinY, shown: pinShown }} />
          </Animated.View>
        </Pressable>
      </Animated.View>
      {pin && target ? (
        <ReAnimated.View pointerEvents={pinReady ? "box-none" : "none"} style={[styles.pin, pinStyle]}>
          <Pressable
            onPress={() => setTipOpen((open) => !open)}
            disabled={!pinReady}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`${countryName(pin.countryCode)}, ${pin.city}, ${pin.ping === null ? "measuring" : `${pin.ping} milliseconds`}`}
            style={styles.pinHit}
          >
            <View style={styles.pinHalo} />
            <View style={styles.pinDot} />
          </Pressable>
          <Animated.View
            pointerEvents="none"
            style={[styles.tip, { opacity: tip, transform: [{ translateY: tip.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }]}
          >
            <Text style={styles.tipFlag}>{flagEmoji(pin.countryCode)}</Text>
            <View>
              <Text style={styles.tipCountry}>{countryName(pin.countryCode)}</Text>
              <Text style={styles.tipCity}>{pin.city}</Text>
            </View>
            <Text style={styles.tipPing}>{pin.ping === null ? "..." : `${pin.ping} ms`}</Text>
          </Animated.View>
        </ReAnimated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { width: SIZE, height: SIZE, alignItems: "center", justifyContent: "center" },
  glow: { position: "absolute", width: SIZE, height: SIZE, borderRadius: SIZE / 2, boxShadow: "0 0 48px 12px rgba(201,168,108,0.35)" },
  ring: { position: "absolute", width: SIZE, height: SIZE, borderRadius: SIZE / 2, borderWidth: 1, borderColor: "rgba(201,168,108,0.5)" },
  burst: { position: "absolute", width: SIZE, height: SIZE, borderRadius: SIZE / 2, borderWidth: 2 },
  arc: {
    position: "absolute",
    width: SIZE + 14,
    height: SIZE + 14,
    borderRadius: (SIZE + 14) / 2,
    borderWidth: 2,
    borderColor: "transparent",
    borderTopColor: colors.gold,
  },
  pressable: { width: SIZE, height: SIZE },
  fill: { flex: 1 },
  pin: { position: "absolute", left: SIZE / 2, top: SIZE / 2, width: 0, height: 0 },
  pinHit: { position: "absolute", left: -16, top: -16, width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  pinHalo: { position: "absolute", width: 16, height: 16, borderRadius: 8, backgroundColor: "rgba(138,191,138,0.25)" },
  pinDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success, boxShadow: "0 0 10px rgba(138,191,138,0.95)" },
  tip: {
    position: "absolute",
    bottom: 20,
    left: -100,
    width: 200,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderVisible,
    backgroundColor: "rgba(26,21,16,0.96)",
  },
  tipFlag: { fontSize: 20 },
  tipCountry: { fontFamily: fonts.uiMedium, fontSize: 13, color: colors.text },
  tipCity: { fontFamily: fonts.mono, fontSize: 10, color: colors.muted },
  tipPing: { marginLeft: "auto", fontFamily: fonts.mono, fontSize: 11, color: colors.success },
  core: { flex: 1, borderRadius: SIZE / 2, borderWidth: 1, overflow: "hidden", alignItems: "center", justifyContent: "center" },
});
