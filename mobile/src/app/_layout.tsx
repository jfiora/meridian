import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from "@expo-google-fonts/inter";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Platform, View } from "react-native";

import { ExpandProvider } from "@/components/expand";
import { Intro } from "@/components/Intro";
import { StoreProvider } from "@/data/store";
import { color } from "@/theme";

export default function RootLayout() {
  const [loaded] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  if (!loaded) return <View style={{ flex: 1, backgroundColor: color.bg }} />;
  const app = (
    <StoreProvider>
      <StatusBar style="light" />
      <ExpandProvider>
        <Stack
          screenOptions={({ route }) => ({
            headerShown: false,
            contentStyle: { backgroundColor: color.bg },
            // A company opened from its card has already grown into place: just fade.
            animation: (route.params as { expand?: string } | undefined)?.expand ? "fade" : "slide_from_right",
          })}
        />
      </ExpandProvider>
      <Intro />
    </StoreProvider>
  );
  // On a desktop browser, show the app at iPhone width so the design reads as
  // it will on the phone. On a real phone the frame fills the screen.
  if (Platform.OS !== "web") return app;
  return (
    <View style={{ flex: 1, backgroundColor: "#0B0A0E", alignItems: "center" }}>
      <View style={{ flex: 1, width: "100%", maxWidth: 430, backgroundColor: color.bg, overflow: "hidden" }}>{app}</View>
    </View>
  );
}
