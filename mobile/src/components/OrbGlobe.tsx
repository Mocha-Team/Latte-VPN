import { Canvas, Circle, Points, RadialGradient, vec } from "@shopify/react-native-skia";
import { useEffect } from "react";
import { interpolateColor, useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import type { GlobeTarget } from "../lib/countries";
import { GLOBE_DOTS } from "../lib/globeDots";

export type OrbMode = "idle" | "connecting" | "connected" | "disconnecting";

const MODES: Record<OrbMode, { speed: number; glow: number; warm: number }> = {
  idle: { speed: 0.22, glow: 0.55, warm: 0 },
  connecting: { speed: 3.4, glow: 0.85, warm: 0.7 },
  connected: { speed: 0.45, glow: 1, warm: 1 },
  disconnecting: { speed: -1.6, glow: 0.5, warm: 0 },
};

const LEVELS = [0, 1, 2, 3];
const TILT = 0.38;
const MAX_TILT = 1.05;
const SETTLE_STIFFNESS = 14;
const SETTLE_DAMPING = 7.5;
const COLD = "#b8aea1";
const WARM = "#ffecc4";
const BODY_COLORS = ["rgba(184,174,161,0.2)", "rgba(184,174,161,0.06)", "rgba(184,174,161,0.1)"];
const BODY_STOPS = [0, 0.7, 1];

function Layer({ level, layers, size, color, glow }: {
  level: number;
  layers: SharedValue<{ x: number; y: number }[][]>;
  size: number;
  color: SharedValue<string>;
  glow: SharedValue<number>;
}) {
  const points = useDerivedValue(() => layers.value[level]);
  const opacity = useDerivedValue(() => (0.25 + level * 0.25) * glow.value);
  return <Points points={points} mode="points" color={color} opacity={opacity} strokeWidth={size * (0.009 + level * 0.0035)} strokeCap="round" />;
}

export function OrbGlobe({ mode, size, target = null, pin }: {
  mode: OrbMode;
  size: number;
  target?: GlobeTarget | null;
  pin?: { x: SharedValue<number>; y: SharedValue<number>; shown: SharedValue<number> };
}) {
  const ownX = useSharedValue(0);
  const ownY = useSharedValue(0);
  const ownShown = useSharedValue(0);
  const pinX = pin?.x ?? ownX;
  const pinY = pin?.y ?? ownY;
  const pinShown = pin?.shown ?? ownShown;
  const reduced = useReducedMotion();
  const c = size / 2;
  const radius = size * 0.4;
  const start = MODES[mode];
  const rot = useSharedValue(0.4);
  const speed = useSharedValue(reduced ? 0 : start.speed);
  const targetSpeed = useSharedValue(reduced ? 0 : start.speed);
  const glow = useSharedValue(start.glow);
  const warm = useSharedValue(start.warm);
  const tilt = useSharedValue(TILT);
  const settle = useSharedValue(0);
  const goalLat = useSharedValue(0);
  const goalLon = useSharedValue(0);

  useEffect(() => {
    const next = MODES[mode];
    targetSpeed.value = reduced ? 0 : next.speed;
    glow.value = withTiming(next.glow, { duration: 700 });
    warm.value = withTiming(next.warm, { duration: 700 });
  }, [mode, reduced, targetSpeed, glow, warm]);

  useEffect(() => {
    if (target) {
      goalLat.value = (target.lat * Math.PI) / 180;
      goalLon.value = (target.lon * Math.PI) / 180;
    }
    settle.value = mode === "connected" && target ? 1 : 0;
  }, [mode, target, goalLat, goalLon, settle]);

  useFrameCallback((frame) => {
    "worklet";
    const dt = Math.min(0.05, (frame.timeSincePreviousFrame ?? 16) / 1000);
    const settling = settle.value === 1;
    const wantedTilt = settling ? Math.max(-MAX_TILT, Math.min(MAX_TILT, goalLat.value)) : TILT;
    tilt.value += (wantedTilt - tilt.value) * Math.min(1, dt * 3);
    if (settling) {
      const gap = -goalLon.value - rot.value;
      const delta = Math.atan2(Math.sin(gap), Math.cos(gap));
      if (reduced) {
        rot.value += delta;
        speed.value = 0;
      } else {
        speed.value += (SETTLE_STIFFNESS * delta - SETTLE_DAMPING * speed.value) * dt;
        rot.value += speed.value * dt;
      }
      pinShown.set(Math.abs(delta) < 0.12 && Math.abs(speed.value) < 0.6 ? 1 : 0);
      const lat = goalLat.value;
      const px = Math.cos(lat) * Math.sin(goalLon.value);
      const pz = Math.cos(lat) * Math.cos(goalLon.value);
      const cr = Math.cos(rot.value);
      const sr = Math.sin(rot.value);
      const z1 = pz * cr - px * sr;
      pinX.set((px * cr + pz * sr) * radius);
      pinY.set(-(Math.sin(lat) * Math.cos(tilt.value) - z1 * Math.sin(tilt.value)) * radius);
    } else {
      pinShown.set(0);
      speed.value += (targetSpeed.value - speed.value) * Math.min(1, dt * 3.2);
      rot.value += speed.value * dt;
    }
  });

  const layers = useDerivedValue(() => {
    const out: { x: number; y: number }[][] = [[], [], [], []];
    const cr = Math.cos(rot.value);
    const sr = Math.sin(rot.value);
    const ct = Math.cos(tilt.value);
    const st = Math.sin(tilt.value);
    for (let i = 0; i < GLOBE_DOTS.length; i += 3) {
      const x = GLOBE_DOTS[i];
      const y = GLOBE_DOTS[i + 1];
      const z = GLOBE_DOTS[i + 2];
      const x1 = x * cr + z * sr;
      const z1 = z * cr - x * sr;
      const depth = y * st + z1 * ct;
      if (depth <= 0.02) continue;
      const level = depth >= 1 ? 3 : Math.floor(depth * 4);
      out[level].push({ x: c + x1 * radius, y: c - (y * ct - z1 * st) * radius });
    }
    return out;
  });

  const color = useDerivedValue(() => interpolateColor(warm.value, [0, 1], [COLD, WARM]) as string);
  const ringOpacity = useDerivedValue(() => 0.22 * glow.value);
  const bodyOpacity = useDerivedValue(() => 0.35 + 0.65 * glow.value);

  return (
    <Canvas style={{ width: size, height: size }} pointerEvents="none">
      <Circle c={vec(c, c)} r={radius} opacity={bodyOpacity}>
        <RadialGradient c={vec(c - radius * 0.3, c - radius * 0.35)} r={radius * 1.45} colors={BODY_COLORS} positions={BODY_STOPS} />
      </Circle>
      {LEVELS.map((level) => (
        <Layer key={level} level={level} layers={layers} size={size} color={color} glow={glow} />
      ))}
      <Circle c={vec(c, c)} r={radius} style="stroke" strokeWidth={1} color={color} opacity={ringOpacity} />
    </Canvas>
  );
}
