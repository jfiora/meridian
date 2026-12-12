import { Redirect } from "expo-router";
import { View } from "react-native";

import { useStore } from "@/data/store";
import { color } from "@/theme";

// A phone with a wallet goes straight to Home; a new one starts onboarding.
export default function Index() {
  const { loaded, address } = useStore();
  if (!loaded) return <View style={{ flex: 1, backgroundColor: color.bg }} />;
  return <Redirect href={address ? "/portfolio" : "/welcome"} />;
}
