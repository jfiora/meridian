import { fileURLToPath } from "node:url";

import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import wasm from "vite-plugin-wasm";

// The app imports the off-chain library's source (../off-chain/src/browser.ts),
// which resolves MeshJS from ../off-chain/node_modules: one copy of MeshJS.
// The polyfill shims get injected into those files too, so point them back at
// this package's copy.
const shim = (name: string) =>
  fileURLToPath(new URL(`./node_modules/vite-plugin-node-polyfills/shims/${name}/dist/index.js`, import.meta.url));

export default defineConfig({
  plugins: [nodePolyfills(), wasm()],
  resolve: {
    alias: {
      "vite-plugin-node-polyfills/shims/buffer": shim("buffer"),
      "vite-plugin-node-polyfills/shims/process": shim("process"),
      "vite-plugin-node-polyfills/shims/global": shim("global"),
    },
  },
  server: {
    fs: { allow: [".."] },
    // Without a provider key in .env.local, local development reads preprod
    // through the published app's API, so nobody has to copy keys around.
    proxy: {
      "/api": { target: process.env.MERIDIAN_API ?? "https://app.joinmeridian.xyz", changeOrigin: true },
      // The company portal's API (backend/) on the same site, so a tunnel can serve both
      // over https for Mercado Pago's redirects and notifications.
      "/company": { target: process.env.COMPANY_API_TARGET ?? "http://localhost:8787" },
      "/webhooks": { target: process.env.COMPANY_API_TARGET ?? "http://localhost:8787" },
      "/demo-api": { target: process.env.COMPANY_API_TARGET ?? "http://localhost:8787" },
    },
    allowedHosts: [".ngrok-free.app", ".ngrok-free.dev", ".ngrok.app", ".ngrok.dev"],
  },
  build: { target: "esnext", chunkSizeWarningLimit: 8000 },
  optimizeDeps: { esbuildOptions: { target: "esnext" } },
});
