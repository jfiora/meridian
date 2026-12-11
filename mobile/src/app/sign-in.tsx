import { router } from "expo-router";
import { useState } from "react";
import { TextInput, View } from "react-native";

import { Steps } from "@/components/Steps";
import { Button, Screen, T } from "@/components/ui";
import { color, font, radius, space } from "@/theme";

// Signing in also creates the investor's wallet, protected by Face ID: there
// is no password and no recovery phrase to write down.
export default function SignIn() {
  const [email, setEmail] = useState("");
  const next = () => router.push("/verify");
  return (
    <Screen
      header={<Steps at={1} />}
      cta={<T v="bodyS" c={color.textMuted} center>By continuing you accept the Terms and the Privacy Policy.</T>}
    >
      <View style={{ gap: space.sm }}>
        <T v="title">Create your account</T>
        <T v="bodyL" c={color.textMuted}>No password needed. You’ll use Face ID.</T>
      </View>
      <View style={{ gap: space.sm }}>
        <Button kind="secondary" label="Continue with Apple" onPress={next} />
        <Button kind="secondary" label="Continue with Google" onPress={next} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: space.xs }}>
          <View style={{ flex: 1, height: 1, backgroundColor: color.line }} />
          <T v="bodyS" c={color.textMuted}>or use your email</T>
          <View style={{ flex: 1, height: 1, backgroundColor: color.line }} />
        </View>
        <TextInput
          accessibilityLabel="Email address"
          value={email}
          onChangeText={setEmail}
          placeholder="Your email"
          placeholderTextColor={color.textMuted}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          keyboardAppearance="dark"
          returnKeyType="next"
          onSubmitEditing={() => email.includes("@") && next()}
          style={{
            fontFamily: font.regular, fontSize: 17, color: color.text, backgroundColor: color.surface, minHeight: 56,
            borderRadius: radius.lg, borderWidth: 1.5, borderColor: email ? color.accent : color.line, paddingHorizontal: 16,
          }}
        />
        <Button label="Continue" onPress={next} disabled={!email.includes("@")} />
      </View>
      <Button kind="ghost" label="I have a Cardano wallet" onPress={next} />
    </Screen>
  );
}
