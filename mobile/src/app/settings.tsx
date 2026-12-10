import Constants from "expo-constants";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Linking, StyleSheet, Text, TextInput, View } from "react-native";
import { Button, Label, Screen, TextButton } from "../components/ui";
import { dnsStore, parseDns } from "../lib/dns";
import { colors, fonts, radius, spacing } from "../lib/theme";
import { useToast } from "../lib/toast";

const REPOSITORY_URL = "https://github.com/Mocha-Team/Latte-VPN";

export default function SettingsScreen() {
  const { show } = useToast();
  const [dns, setDns] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const edited = useRef<string | null>(null);

  useEffect(() => {
    dnsStore.get().then((servers) => setDns(servers.join(", ")), () => setDns(""));
  }, []);

  useEffect(() => () => {
    if (edited.current === null) return;
    const servers = parseDns(edited.current);
    if (servers) dnsStore.save(servers).catch(() => show("Could not save the DNS setting", "error"));
    else show("DNS not changed: not a valid IP address", "error");
  }, [show]);

  function change(text: string) {
    edited.current = text;
    setDns(text);
    setInvalid(false);
  }

  function done() {
    if (parseDns(dns ?? "") === null) setInvalid(true);
    else router.back();
  }

  return (
    <Screen>
      <View style={styles.content}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">Settings</Text>
          <TextButton label="Done" onPress={done} />
        </View>

        <View style={styles.group}>
          <Label>Custom DNS</Label>
          <TextInput
            value={dns ?? ""}
            editable={dns !== null}
            onChangeText={change}
            onBlur={() => setInvalid(parseDns(dns ?? "") === null)}
            placeholder="Automatic"
            placeholderTextColor={colors.dim}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Custom DNS servers"
            style={styles.input}
          />
          <Text style={[styles.hint, invalid && styles.invalid]}>
            {invalid ? "That is not a valid IP address." : "IP addresses, separated by commas. Servers the tunnel does not route are ignored. Applies next time you connect."}
          </Text>
        </View>

        <View style={styles.footer}>
          <Button label="GitHub" variant="ghost" onPress={() => void Linking.openURL(REPOSITORY_URL).catch(() => show("Could not open GitHub", "error"))} style={styles.github} />
          <Text style={styles.version}>Version {Constants.expoConfig?.version ?? "unknown"}</Text>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: spacing.screen, paddingTop: 20, paddingBottom: 20, gap: 24 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontFamily: fonts.uiSemiBold, fontSize: 24, letterSpacing: -0.4, color: colors.text },
  group: { gap: 8 },
  input: {
    height: 50,
    borderRadius: radius.medium,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    fontFamily: fonts.mono,
    fontSize: 13,
    color: colors.text,
  },
  hint: { fontFamily: fonts.ui, fontSize: 13, color: colors.muted },
  invalid: { color: colors.dangerText },
  footer: { marginTop: "auto", alignItems: "center", gap: 10 },
  github: { alignSelf: "stretch" },
  version: { fontFamily: fonts.mono, fontSize: 11, color: colors.dim },
});
