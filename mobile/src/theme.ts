import { Platform } from "react-native";

// Meridian design tokens for the app. Values come from brand/tokens/tokens.json
// (Quantum theme) and match the Figma variables of "Meridian — Investor app".

export const color = {
  bg: "#141318", // Quantum
  surface: "#25232C", // Dark Alloy
  track: "#34313D", // line
  line: "#34313D",
  lineStrong: "#6F687E", // Violet Steel: lines only
  text: "#EEEAF4", // Quartz
  textMuted: "#9D97AF", // Haze
  accent: "#B7B1CB", // Silver Lilac
  accentInk: "#141318",
  highlight: "#E3A04A", // Horizon Gold: investors
  risk: "#E07A68", // Ember: risk only
  scan: "#5FD39A", // identity scan only: a captured part of the face or the ID
  chart: ["#9D8AD5", "#D18E35", "#04A19B", "#C65B48"],
} as const;

export const space = { xxs: 4, xs: 8, sm: 12, md: 16, lg: 24, xl: 32, xxl: 48 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 24, full: 999 } as const;

export const font = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
} as const;

// Text styles, same names as the Figma text styles.
export const type = {
  figureXL: { fontFamily: font.semibold, fontSize: 44, lineHeight: 48, letterSpacing: -0.88 },
  figureL: { fontFamily: font.semibold, fontSize: 32, lineHeight: 36, letterSpacing: -0.48 },
  display: { fontFamily: font.semibold, fontSize: 32, lineHeight: 38, letterSpacing: -0.64 },
  title: { fontFamily: font.semibold, fontSize: 24, lineHeight: 30, letterSpacing: -0.24 },
  heading: { fontFamily: font.semibold, fontSize: 18, lineHeight: 24, letterSpacing: -0.09 },
  bodyL: { fontFamily: font.regular, fontSize: 17, lineHeight: 26 },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 22 },
  bodyStrong: { fontFamily: font.medium, fontSize: 15, lineHeight: 22 },
  bodyS: { fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: font.medium, fontSize: 12, lineHeight: 16 },
  eyebrow: { fontFamily: font.bold, fontSize: 11, lineHeight: 16, letterSpacing: 1.98, textTransform: "uppercase" },
  button: { fontFamily: font.semibold, fontSize: 16, lineHeight: 20 },
} as const;

export type TypeName = keyof typeof type;

/** Addresses and hashes: monospace, and free of Inter's "8x7" → "8×7" ligature. */
export const mono = Platform.select({ ios: "Menlo", default: "monospace" });
