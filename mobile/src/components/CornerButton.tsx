import type { ReactNode } from "react";
import { Pressable, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function CornerButton({ side, label, onPress, disabled, children }: {
  side: "left" | "right";
  label: string;
  onPress: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.button, { top: insets.top + 10, [side]: 16 }, (pressed || disabled) && styles.dim]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    position: "absolute",
    zIndex: 10,
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    backgroundColor: "rgba(255,255,255,0.05)",
  },
  dim: { opacity: 0.5 },
});
