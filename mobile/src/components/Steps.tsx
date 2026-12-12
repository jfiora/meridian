import { View } from "react-native";

import { color } from "@/theme";

// Onboarding progress: account → identity → wallet.
export function Steps({ at }: { at: 1 | 2 | 3 }) {
  return (
    <View style={{ flex: 1, flexDirection: "row", gap: 6, marginRight: 36 }}>
      {[1, 2, 3].map((i) => (
        <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= at ? color.accent : color.track }} />
      ))}
    </View>
  );
}
