import { router } from "expo-router";
import { useState } from "react";
import { Platform, TextInput, View } from "react-native";

import { Steps } from "@/components/Steps";
import { Button, Screen, T } from "@/components/ui";
import { color, font, radius, space } from "@/theme";

// The embedded wallet is created as part of sign-in (no seed phrase).
export default function SignIn() {
  const [email, setEmail] = useState("");
  const next = () => router.push("/verify");
  const providers = Platform.OS === "android" ? ["Google", "Apple"] : ["Apple", "Google"];
  return (
    <Screen
      header={<Steps at={1} />}
      cta={
        <>
          <Button kind="ghost" label="Use an existing Cardano wallet" onPress={next} />
          <T v="caption" c={color.textMuted} center>By continuing you accept the Terms and the Privacy Policy.</T>
        </>
      }
    >
      <View style={{ gap: space.md }}>
        <T v="title">Create your account</T>
        <T c={color.textMuted}>We set up a secure wallet for you while you sign in. No seed phrase to write down.</T>
      </View>
      <View style={{ gap: space.sm }}>
        {providers.map((p) => <Button key={p} kind="secondary" label={`Continue with ${p}`} onPress={next} />)}
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: 4 }}>
          <View style={{ flex: 1, height: 1, backgroundColor: color.track }} />
          <T v="bodyS" c={color.textMuted}>or</T>
          <View style={{ flex: 1, height: 1, backgroundColor: color.track }} />
        </View>
        <View style={{ gap: 6 }}>
          <T v="caption" c={color.textMuted}>Email</T>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@email.com"
            placeholderTextColor={color.textMuted}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            keyboardAppearance="dark"
            style={{
              fontFamily: font.regular, fontSize: 17, color: color.text, backgroundColor: color.surface,
              borderRadius: radius.lg, borderWidth: 1.5, borderColor: email ? color.accent : color.line, paddingHorizontal: 16, paddingVertical: 15,
            }}
          />
        </View>
        <Button label="Continue with email" onPress={next} disabled={!email.includes("@")} />
      </View>
    </Screen>
  );
}
