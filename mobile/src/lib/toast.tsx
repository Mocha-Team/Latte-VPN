import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RiseIn } from "../components/Motion";
import { colors, fonts, radius } from "./theme";

type Tone = "info" | "error";

type ToastValue = {
  show: (message: string, tone?: Tone) => void;
};

const ToastContext = createContext<ToastValue | null>(null);
const VISIBLE_MS = 3000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ id: number; message: string; tone: Tone } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();

  const show = useCallback((message: string, tone: Tone = "info") => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ id: Date.now(), message, tone });
    timer.current = setTimeout(() => setToast(null), VISIBLE_MS);
  }, []);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const value = useMemo(() => ({ show }), [show]);
  const error = toast?.tone === "error";

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <RiseIn key={toast.id} distance={14} style={[styles.wrap, { bottom: insets.bottom + 24 }]}>
          <View pointerEvents="none" accessibilityLiveRegion="polite" style={[styles.toast, error && styles.toastError]}>
            <View style={[styles.dot, { backgroundColor: error ? colors.danger : colors.gold }]} />
            <Text style={[styles.text, error && { color: colors.dangerText }]}>{toast.message}</Text>
          </View>
        </RiseIn>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const value = useContext(ToastContext);
  if (!value) throw new Error("useToast must be used inside ToastProvider");
  return value;
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 20, right: 20 },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: radius.medium,
    borderWidth: 1,
    borderColor: colors.borderVisible,
    backgroundColor: "rgba(29,25,22,0.97)",
    paddingHorizontal: 16,
    paddingVertical: 13,
    boxShadow: "0 12px 40px rgba(0,0,0,0.5)",
  },
  toastError: { borderColor: "rgba(212,124,107,0.3)" },
  dot: { width: 6, height: 6, borderRadius: 3 },
  text: { flex: 1, fontFamily: fonts.ui, fontSize: 14, color: colors.text },
});
