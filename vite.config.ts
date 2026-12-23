import { defineConfig } from "vite";
import { resolve } from "path";

export default defineConfig({
  clearScreen: false,
  server: {
    watch: { ignored: ["**/src-tauri/**","**/dist/**"] },
    port: 1420,
    strictPort: true,
    host: "127.0.0.1",
    fs: {
      allow: ["..", "../packs"]
    }
  },
  build: {
    target: "es2022",
    outDir: "dist",
    rollupOptions: {
      input: {
        pet: resolve(__dirname, "pet.html"),
        studio: resolve(__dirname, "studio.html")
      }
    }
  }
});
