import { useEffect, useRef, type RefObject } from "react";
import { isLand, loadLandMask } from "./globe-land";

export type OrbMode = "idle" | "connecting" | "connected" | "disconnecting";

const DOT_COUNT = 4200;
const TILT = 0.38;
const MAX_TILT = 1.05;
const SETTLE_STIFFNESS = 14;
const SETTLE_DAMPING = 7.5;

export interface GlobeTarget {
  lat: number;
  lon: number;
}

const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

const MODES: Record<OrbMode, { speed: number; glow: number; rgb: [number, number, number] }> = {
  idle: { speed: 0.22, glow: 0.55, rgb: [184, 174, 161] },
  connecting: { speed: 3.4, glow: 0.85, rgb: [232, 201, 138] },
  connected: { speed: 0.45, glow: 1, rgb: [255, 236, 196] },
  disconnecting: { speed: -1.6, glow: 0.5, rgb: [184, 174, 161] },
};

function buildDots(mask: Uint8Array | null): Float32Array {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const out: number[] = [];
  for (let i = 0; i < DOT_COUNT; i++) {
    const y = 1 - (i / (DOT_COUNT - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const x = Math.cos(golden * i) * r;
    const z = Math.sin(golden * i) * r;
    if (mask && !isLand(mask, (Math.asin(y) * 180) / Math.PI, (Math.atan2(x, z) * 180) / Math.PI)) continue;
    if (!mask && i % 3 !== 0) continue;
    out.push(x, y, z);
  }
  return Float32Array.from(out);
}

export function OrbGlobe({ mode, target, pinRef }: { mode: OrbMode; target: GlobeTarget | null; pinRef: RefObject<HTMLDivElement | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef(mode);
  const targetRef = useRef(target);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    targetRef.current = target;
  }, [target]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let dots = buildDots(null);
    let cancelled = false;
    loadLandMask().then((mask) => {
      if (!cancelled && mask) dots = buildDots(mask);
    });

    const start = MODES[modeRef.current];
    let rot = 0.4;
    let tilt = TILT;
    let pinShown = false;
    let pinElement: HTMLDivElement | null = null;
    let speed = start.speed;
    let glow = start.glow;
    const rgb = [...start.rgb];
    let last = performance.now();
    let raf = 0;

    const draw = () => {
      const size = canvas.clientWidth;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(size * dpr)) {
        canvas.width = Math.round(size * dpr);
        canvas.height = Math.round(size * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const c = size / 2;
      const R = size * 0.4;
      const cr = Math.cos(rot);
      const sr = Math.sin(rot);
      const ct = Math.cos(tilt);
      const st = Math.sin(tilt);
      const color = `${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0}`;

      const halo = ctx.createRadialGradient(c, c, R * 0.6, c, c, R * 1.25);
      halo.addColorStop(0, `rgba(${color},0)`);
      halo.addColorStop(0.75, `rgba(${color},${(0.08 * glow).toFixed(3)})`);
      halo.addColorStop(1, `rgba(${color},0)`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(c, c, R * 1.25, 0, Math.PI * 2);
      ctx.fill();

      const body = ctx.createRadialGradient(c - R * 0.3, c - R * 0.35, R * 0.05, c, c, R);
      body.addColorStop(0, `rgba(${color},${(0.05 + 0.1 * glow).toFixed(3)})`);
      body.addColorStop(0.65, `rgba(${color},${(0.02 + 0.03 * glow).toFixed(3)})`);
      body.addColorStop(1, `rgba(${color},${(0.05 * glow).toFixed(3)})`);
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(c, c, R, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < dots.length; i += 3) {
        const x1 = dots[i] * cr + dots[i + 2] * sr;
        const z1 = dots[i + 2] * cr - dots[i] * sr;
        const y2 = dots[i + 1] * ct - z1 * st;
        const depth = dots[i + 1] * st + z1 * ct;
        if (depth <= 0.02) continue;
        const alpha = (0.1 + depth * depth * 0.9) * glow;
        const radius = 0.55 + depth * 0.45;
        ctx.fillStyle = `rgba(${color},${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(c + x1 * R, c - y2 * R, radius, radius * Math.max(0.25, depth), Math.atan2(-y2, x1) - Math.PI / 2, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(c, c, R, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${color},${(0.22 * glow).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.stroke();

      const pin = pinRef.current;
      const goal = targetRef.current;
      if (pin && goal) {
        const lat = (goal.lat * Math.PI) / 180;
        const lon = (goal.lon * Math.PI) / 180;
        const px = Math.cos(lat) * Math.sin(lon);
        const pz = Math.cos(lat) * Math.cos(lon);
        const x1 = px * cr + pz * sr;
        const z1 = pz * cr - px * sr;
        const y2 = Math.sin(lat) * ct - z1 * st;
        pin.style.transform = `translate(${(x1 * R).toFixed(2)}px, ${(-y2 * R).toFixed(2)}px)`;
      }
    };

    const setPinShown = (shown: boolean) => {
      const pin = pinRef.current;
      if (!pin) return;
      if (pin !== pinElement) {
        pinElement = pin;
        pinShown = !shown;
      }
      if (shown === pinShown) return;
      pinShown = shown;
      pin.style.opacity = shown ? "1" : "0";
      pin.style.visibility = shown ? "visible" : "hidden";
    };

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const target = MODES[modeRef.current];
      const ease = Math.min(1, dt * 3.2);
      glow += (target.glow - glow) * ease;
      for (let k = 0; k < 3; k++) rgb[k] += (target.rgb[k] - rgb[k]) * ease;
      const goal = modeRef.current === "connected" ? targetRef.current : null;
      const wantedTilt = goal ? Math.max(-MAX_TILT, Math.min(MAX_TILT, (goal.lat * Math.PI) / 180)) : TILT;
      tilt += (wantedTilt - tilt) * Math.min(1, dt * 3);
      if (goal) {
        const delta = wrapAngle((-goal.lon * Math.PI) / 180 - rot);
        if (reduced) {
          rot += delta;
          speed = 0;
        } else {
          speed += (SETTLE_STIFFNESS * delta - SETTLE_DAMPING * speed) * dt;
          rot += speed * dt;
        }
        setPinShown(Math.abs(delta) < 0.12 && Math.abs(speed) < 0.6);
      } else {
        setPinShown(false);
        speed += ((reduced ? 0 : target.speed) - speed) * ease;
        rot += speed * dt;
      }
      if (!document.hidden) draw();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="h-full w-full" />;
}
