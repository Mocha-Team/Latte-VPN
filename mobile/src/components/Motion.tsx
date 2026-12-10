import { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, View, type StyleProp, type ViewStyle } from "react-native";
import ReAnimated, { Easing as WorkletEasing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { easeFluid } from "../lib/theme";

export const fluid = Easing.bezier(...easeFluid);

export function RiseIn({ children, delay = 0, from = 0, distance = 10, style }: {
  children: ReactNode;
  delay?: number;
  from?: number;
  distance?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const progress = useState(() => new Animated.Value(0))[0];

  useEffect(() => {
    const animation = Animated.timing(progress, { toValue: 1, duration: 520, delay, easing: fluid, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [progress, delay]);

  const transform = [
    { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) },
    { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [from === 0 ? distance : 0, 0] }) },
    { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1] }) },
  ];

  return <Animated.View style={[style, { opacity: progress, transform }]}>{children}</Animated.View>;
}

export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const [height, setHeight] = useState(0);
  const progress = useSharedValue(open ? 1 : 0);

  useEffect(() => {
    progress.set(withTiming(open ? 1 : 0, { duration: 420, easing: WorkletEasing.bezier(...easeFluid) }));
  }, [open, progress]);

  const animated = useAnimatedStyle(() => ({ height: progress.get() * height, opacity: progress.get() }));

  return (
    <ReAnimated.View
      style={[{ overflow: "hidden" }, animated]}
      pointerEvents={open ? "auto" : "none"}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
    >
      <View style={{ position: "absolute", left: 0, right: 0, top: 0 }} onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
        {children}
      </View>
    </ReAnimated.View>
  );
}

export function useLoop(duration: number, active: boolean) {
  const value = useState(() => new Animated.Value(0))[0];

  useEffect(() => {
    value.setValue(0);
    if (!active) return;
    let loop: Animated.CompositeAnimation | null = null;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (cancelled || reduced) return;
      loop = Animated.loop(Animated.timing(value, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }));
      loop.start();
    });
    return () => {
      cancelled = true;
      loop?.stop();
    };
  }, [value, duration, active]);

  return value;
}
