import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useState } from "react";
import { StyleSheet, Text, TextInput } from "react-native";
import { colors, fonts, radius } from "../lib/theme";
import { useVpn } from "../lib/vpn";
import { Sheet } from "./Sheet";
import { Button } from "./ui";

export function ImportSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { addProfile } = useVpn();
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function close() {
    setText("");
    setName("");
    setError("");
    onClose();
  }

  async function chooseFile() {
    setError("");
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (result.canceled) return;
      setText(await new File(result.assets[0].uri).text());
    } catch {
      setError("Could not read that file");
    }
  }

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await addProfile(text, name);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save this config");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet visible={visible} title="Import config" onClose={close}>
      <TextInput
        value={text}
        onChangeText={(value) => {
          setText(value);
          setError("");
        }}
        placeholder="Paste a WireGuard config"
        placeholderTextColor={colors.dim}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        autoComplete="off"
        importantForAutofill="no"
        textAlignVertical="top"
        accessibilityLabel="Config text"
        style={[styles.input, styles.area, styles.mono]}
      />
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder="Name (optional)"
        placeholderTextColor={colors.dim}
        maxLength={40}
        accessibilityLabel="Config name"
        style={styles.input}
      />
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      <Button label="Choose file" variant="ghost" onPress={() => void chooseFile()} disabled={busy} />
      <Button label="Import" onPress={() => void submit()} loading={busy} disabled={!text.trim()} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.medium,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    fontFamily: fonts.ui,
    fontSize: 15,
    color: colors.text,
  },
  area: { height: 150 },
  mono: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 18 },
  error: { fontFamily: fonts.mono, fontSize: 12, color: colors.dangerText },
});
