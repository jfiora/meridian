// The Apple Wallet app icon: Apple's Wallet glyph (assets/brand/apple-wallet.png,
// from Wikimedia Commons) on the black rounded square iOS draws it on.
import { Image, View } from "react-native";

export function AppleWalletIcon({ size = 44 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.225, backgroundColor: "#000", alignItems: "center", justifyContent: "center" }}>
      <Image source={require("../../assets/brand/apple-wallet.png")} style={{ width: size * 0.7, height: size * 0.7 * (248 / 330) }} accessibilityIgnoresInvertColors />
    </View>
  );
}
