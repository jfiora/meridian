import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import wasm from "vite-plugin-wasm";

// The app page imports the off-chain library's source (../off-chain/src/browser.ts),
// which resolves MeshJS from ../off-chain/node_modules: one copy of MeshJS.
// The polyfill shims get injected into those files too, so point them back at
// this package's copy.
const shim = (name: string) =>
  fileURLToPath(new URL(`./node_modules/vite-plugin-node-polyfills/shims/${name}/dist/index.js`, import.meta.url));

const page = (name: string) => fileURLToPath(new URL(`./${name}`, import.meta.url));

export default defineConfig({
  plugins: [react(), nodePolyfills(), wasm()],
  resolve: {
    alias: {
      "vite-plugin-node-polyfills/shims/buffer": shim("buffer"),
      "vite-plugin-node-polyfills/shims/process": shim("process"),
      "vite-plugin-node-polyfills/shims/global": shim("global"),
    },
  },
  server: { fs: { allow: [".."] } },
  build: {
    target: "esnext",
    chunkSizeWarningLimit: 8000,
    rollupOptions: {
      input: {
        main: page("index.html"),
        app: page("app.html"),
      },
    },
  },
  optimizeDeps: { esbuildOptions: { target: "esnext" } },
});
