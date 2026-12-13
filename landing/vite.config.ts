import { cpSync, readFileSync, writeFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Publishes ../deck at /deck/, with the brand files it uses. Build only, not in `dev`. */
function pitchDeck(): Plugin {
  return {
    name: "pitch-deck",
    apply: "build",
    closeBundle() {
      cpSync("../deck", "dist/deck", { recursive: true });
      for (const path of ["tokens/tokens.css", "icons/favicon.svg", "logo/svg/meridian-horizontal-dark.svg", "logo/svg/meridian-stacked-dark.svg"]) {
        cpSync(`../brand/${path}`, `dist/brand/${path}`);
      }
      // So that /deck, without the final slash, finds its files too.
      const html = readFileSync("dist/deck/index.html", "utf8");
      writeFileSync("dist/deck/index.html", html.replace("<head>", '<head>\n    <base href="/deck/" />'));
    },
  };
}

export default defineConfig({
  plugins: [react(), pitchDeck()],
  server: { fs: { allow: [".."] } },
  build: {
    target: "esnext",
    rollupOptions: {
      output: {
        manualChunks: {
          three: ["three"],
          motion: ["gsap", "@gsap/react", "lenis"],
        },
      },
    },
  },
});
