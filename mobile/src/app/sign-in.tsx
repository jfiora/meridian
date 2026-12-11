import { router } from "expo-router";
import { useState } from "react";
import { TextInput, View } from "react-native";

import { Steps } from "@/components/Steps";
import { Button, InfoLine, Screen, T } from "@/components/ui";
import { problem, useStore } from "@/data/store";
import { color, font, radius, space } from "@/theme";

// Creating the account creates the investor's wallet on this phone, protected
// by Face ID: there is no password and no recovery phrase to write down.
export default function SignIn() {
  const { signUp } = useStore();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const ok = name.trim().length >= 2;

  const create = async () => {
    if (!ok || busy) return;
    setBusy(true);
    setFailed(null);
    try {
      await signUp(name.trim());
      router.replace("/verify");
    } catch (e) {
      setFailed(problem(e) ?? "Face ID is needed to protect your wallet.");
      setBusy(false);
    }
  };

  return (
    <Screen
      header={<Steps at={1} />}
      cta={
        <>
          <Button label={busy ? "Creating your account…" : "Create account"} icon="face-id" disabled={!ok || busy} onPress={create} />
          {failed && <T v="bodyS" c={color.risk} center>{failed}</T>}
          <T v="bodyS" c={color.textMuted} center>By continuing you accept the Terms and the Privacy Policy.</T>
        </>
      }
    >
      <View style={{ gap: space.sm }}>
        <T v="title">Create your account</T>
        <T v="bodyL" c={color.textMuted}>No password needed. You’ll use Face ID.</T>
      </View>
      <View style={{ gap: space.xs }}>
        <T v="bodyStrong">Your name</T>
        <TextInput
          accessibilityLabel="Your name"
          value={name}
          onChangeText={setName}
          placeholder="First and last name"
          placeholderTextColor={color.textMuted}
          autoCapitalize="words"
          autoComplete="name"
          keyboardAppearance="dark"
          returnKeyType="done"
          onSubmitEditing={create}
          style={{
            fontFamily: font.regular, fontSize: 17, color: color.text, backgroundColor: color.surface, minHeight: 56,
            borderRadius: radius.lg, borderWidth: 1.5, borderColor: name ? color.accent : color.line, paddingHorizontal: 16,
          }}
        />
      </View>
      <InfoLine icon="shield">Your wallet lives on this phone. Only your Face ID can move your money, not even Meridian.</InfoLine>
    </Screen>
  );
}
