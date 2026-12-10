import { useEffect, useState } from "react";
import { Animated, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../lib/auth";
import { colors, fonts, radius, spacing } from "../lib/theme";
import { fluid, RiseIn } from "./Motion";
import { OrbGlobe } from "./OrbGlobe";
import { ApiKeyInput, signInErrorText } from "./SignInForm";
import { Button, Label, Screen, TextButton } from "./ui";

const STEPS = ["start", "access"];

function Arrow({ flip, color }: { flip?: boolean; color: string }) {
  return <Text style={[styles.arrow, { color }, flip && { transform: [{ scaleX: -1 }] }]}>→</Text>;
}

function Mark({ small }: { small: boolean }) {
  const scale = useState(() => new Animated.Value(1))[0];

  useEffect(() => {
    Animated.timing(scale, { toValue: small ? 0.72 : 1, duration: 700, easing: fluid, useNativeDriver: true }).start();
  }, [scale, small]);

  return (
    <Animated.View style={[styles.markWrap, { transform: [{ scale }] }]}>
      <View style={styles.markGlow} />
      <OrbGlobe mode={small ? "connected" : "idle"} size={190} />
    </Animated.View>
  );
}

export function Welcome() {
  const { signIn, finishSetup } = useAuth();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const progress = useState(() => new Animated.Value(1))[0];
  const candidate = apiKey.trim();
  const keyValid = candidate.startsWith("mocha_") && candidate.length > 8;

  useEffect(() => {
    Animated.timing(progress, { toValue: step + 1, duration: 700, easing: fluid, useNativeDriver: false }).start();
  }, [progress, step]);

  function go(next: number) {
    setDir(next > step ? 1 : -1);
    setError("");
    setStep(next);
  }

  async function submit() {
    if (step === 0) return go(1);
    if (busy || !keyValid) return;
    setBusy(true);
    setError("");
    try {
      await signIn(candidate);
      finishSetup();
    } catch (e) {
      setError(signInErrorText(e));
      setBusy(false);
    }
  }

  const hint = !keyValid && apiKey.length > 0 && !error ? "Key must start with mocha_" : error;

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Mark small={step > 0} />

        <View style={styles.meta}>
          <Label>{`${String(step + 1).padStart(2, "0")} / ${String(STEPS.length).padStart(2, "0")}`}</Label>
          <View style={styles.dots}>
            {STEPS.map((name, i) => (
              <Pressable key={name} onPress={() => i < step && go(i)} hitSlop={6} accessibilityLabel={`Go to step ${i + 1}`}>
                <View style={[styles.dot, i === step ? styles.dotActive : i < step ? styles.dotDone : null]} />
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.track}>
          <Animated.View style={[styles.trackFill, { width: progress.interpolate({ inputRange: [0, STEPS.length], outputRange: ["0%", "100%"] }) }]} />
        </View>

        <RiseIn key={step} from={dir * 36} style={styles.body}>
          {step === 0 ? (
            <View>
              <Label>Latte VPN</Label>
              <Text style={styles.headline}>
                Private tunnels,{"\n"}
                <Text style={styles.serif}>brewed</Text> for your phone.
              </Text>
              <Text style={styles.copy}>One key connects this phone to the Mocha network. Pick a location and your traffic leaves from there.</Text>
            </View>
          ) : (
            <View>
              <Label>Step 01, access</Label>
              <Text style={styles.title}>
                What is your <Text style={styles.serif}>API key</Text>?
              </Text>
              <View style={styles.fieldGap}>
                <ApiKeyInput
                  value={apiKey}
                  onChange={(text) => {
                    setApiKey(text);
                    setError("");
                  }}
                  onSubmit={() => void submit()}
                  editable={!busy}
                  error={hint}
                  autoFocus
                />
              </View>
              <View style={styles.getKey}>
                <Text style={styles.small}>No key yet?</Text>
                <Pressable onPress={() => void Linking.openURL("https://mocha.my/api-keys")} hitSlop={6} accessibilityRole="link">
                  <Text style={styles.keyLink}>Create a VPN app key at mocha.my/api-keys</Text>
                </Pressable>
              </View>
              <View style={styles.skip}>
                <TextButton label="Skip, I only use my own WireGuard configs" onPress={finishSetup} />
              </View>
            </View>
          )}
        </RiseIn>

        <View style={styles.nav}>
          <Pressable
            onPress={() => go(step - 1)}
            disabled={step === 0 || busy}
            accessibilityRole="button"
            accessibilityLabel="Previous step"
            style={({ pressed }) => [styles.back, (step === 0 || busy) && styles.backDisabled, pressed && { transform: [{ scale: 0.96 }] }]}
          >
            <Arrow flip color={colors.secondary} />
          </Pressable>
          <Button
            label={step === 0 ? "Begin setup" : busy ? "Signing in" : "Sign in"}
            onPress={() => void submit()}
            disabled={step === 1 && (!keyValid || busy)}
            style={styles.next}
            trailing={
              <View style={styles.nextIcon}>
                <Arrow color={colors.onGold} />
              </View>
            }
          />
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingHorizontal: spacing.screen + 4, paddingTop: 24, paddingBottom: 24 },
  markWrap: { alignSelf: "center", width: 190, height: 190, alignItems: "center", justifyContent: "center" },
  markGlow: { position: "absolute", width: 120, height: 120, borderRadius: 60, boxShadow: "0 0 70px 24px rgba(201,168,108,0.16)" },
  meta: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 16, marginBottom: 14 },
  dots: { flexDirection: "row", gap: 6 },
  dot: { width: 12, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.1)" },
  dotActive: { width: 28, backgroundColor: colors.gold },
  dotDone: { backgroundColor: "rgba(201,168,108,0.6)" },
  track: { height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.05)", overflow: "hidden", marginBottom: 24 },
  trackFill: { height: "100%", borderRadius: 2, backgroundColor: colors.gold },
  body: { flex: 1 },
  headline: { fontFamily: fonts.uiSemiBold, fontSize: 36, lineHeight: 40, letterSpacing: -0.6, color: colors.text, marginTop: 12 },
  title: { fontFamily: fonts.uiSemiBold, fontSize: 28, lineHeight: 33, letterSpacing: -0.4, color: colors.text, marginTop: 12 },
  serif: { fontFamily: fonts.serifItalic, color: colors.goldBright },
  copy: { fontFamily: fonts.ui, fontSize: 15, lineHeight: 23, color: colors.secondary, marginTop: 14 },
  fieldGap: { marginTop: 22 },
  getKey: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 16 },
  small: { fontFamily: fonts.mono, fontSize: 12, color: colors.muted },
  keyLink: { fontFamily: fonts.mono, fontSize: 12, color: colors.goldBright, textDecorationLine: "underline" },
  skip: { marginTop: 14, alignItems: "flex-start" },
  nav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 24 },
  back: {
    width: 50,
    height: 50,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.04)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
  },
  backDisabled: { opacity: 0.3 },
  next: { minWidth: 190 },
  nextIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.1)" },
  arrow: { fontFamily: fonts.mono, fontSize: 18 },
});
