import { messageFor, type Usage } from "./api";

export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = Math.max(0, bytes);
  let unit = 0;
  const text = () => (unit === 0 || value >= 10 ? String(Math.round(value)) : value.toFixed(1));
  while (unit < units.length - 1 && (value >= 1000 || Number(text()) >= 1000)) {
    value /= 1000;
    unit++;
  }
  return `${text()} ${units[unit]}`;
}

export function formatReset(resetsAt: string): string {
  const date = new Date(resetsAt);
  if (!resetsAt || Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function errorText(code: string, resetsAt?: string): string {
  const base = messageFor(code);
  const reset = code === "blocked" && resetsAt ? formatReset(resetsAt) : "";
  return reset ? `${base} Resets ${reset}.` : base;
}

export function isCapped(usage: Usage | null): boolean {
  return !!usage?.blocked && !(Date.parse(usage.resetsAt) <= Date.now());
}

export function flagEmoji(countryCode: string): string {
  return String.fromCodePoint(...[...countryCode.slice(0, 2).toUpperCase()].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}
