import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: {
      shader2ts: "./transpile2ts.ts",
    },
    format: ["esm"],
    outDir: "../bin",
    clean: true,
    minify: true,
    platform: "node",
    target: "node20",
    fixedExtension: true,
    dts: false,
    deps: {
      alwaysBundle: [/^[^./]/],
      onlyBundle: false,
    },
  },
});
