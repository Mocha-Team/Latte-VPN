import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ApiError, messageFor } from "../lib/api";
import { useAuth } from "../lib/auth";
import { colors, fonts, radius } from "../lib/theme";
import { RiseIn } from "./Motion";
import { Button } from "./ui";

const signInMessages: Record<string, string> = {
  unauthorized: "That key was not accepted",
  vpn_disabled: "The VPN is turned off right now",
  network: "Could not reach Mocha",
};

export function signInErrorText(error: unknown): string {
  const code = error instanceof ApiError ? error.code : "server_error";
  return signInMessages[code] ?? messageFor(code);
}

export function ApiKeyInput({ value, onChange, onSubmit, editable, error, autoFocus }: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  editable: boolean;
  error: string;
  autoFocus?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <View>
      <View style={styles.field}>
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder="mocha_..."
          placeholderTextColor={colors.dim}
          secureTextEntry={!visible}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          importantForAutofill="no"
          returnKeyType="go"
          onSubmitEditing={onSubmit}
          editable={editable}
          autoFocus={autoFocus}
          accessibilityLabel="API key"
          style={[styles.input, !!error && { borderColor: "rgba(212,124,107,0.5)" }]}
        />
        <Pressable onPress={() => setVisible((v) => !v)} hitSlop={8} accessibilityRole="button" style={styles.toggle}>
          <Text style={styles.toggleText}>{visible ? "Hide" : "Show"}</Text>
        </Pressable>
      </View>
      {error ? (
        <RiseIn distance={-6} style={styles.errorBox}>
          <Text style={styles.errorText} accessibilityLiveRegion="polite">{error}</Text>
        </RiseIn>
      ) : null}
    </View>
  );
}

export function SignInForm() {
  const { signIn } = useAuth();
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const candidate = apiKey.trim();

  async function submit() {
    if (busy || !candidate) return;
    setBusy(true);
    setError("");
    try {
      await signIn(candidate);
      setApiKey("");
    } catch (e) {
      setError(signInErrorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.form}>
      <Text style={styles.explanation}>Sign in with a VPN app key from mocha.my/api-keys to use Latte locations.</Text>
      <ApiKeyInput
        value={apiKey}
        onChange={(text) => {
          setApiKey(text);
          setError("");
        }}
        onSubmit={submit}
        editable={!busy}
        error={error}
      />
      <Button label="Sign in" onPress={submit} loading={busy} disabled={!candidate} />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 12 },
  explanation: { fontFamily: fonts.ui, fontSize: 14, lineHeight: 21, color: colors.secondary },
  field: { justifyContent: "center" },
  input: {
    minHeight: 52,
    paddingLeft: 16,
    paddingRight: 64,
    borderRadius: radius.medium,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    fontFamily: fonts.mono,
    fontSize: 14,
    color: colors.text,
  },
  toggle: { position: "absolute", right: 14 },
  toggleText: { fontFamily: fonts.mono, fontSize: 12, color: colors.muted },
  errorBox: {
    marginTop: 10,
    borderRadius: radius.medium,
    borderWidth: 1,
    borderColor: "rgba(248,113,113,0.2)",
    backgroundColor: "rgba(248,113,113,0.05)",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  errorText: { fontFamily: fonts.mono, fontSize: 12, color: colors.dangerText },
});
