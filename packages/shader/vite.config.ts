import { defineConfig } from "vite-plus";
import { libraryPackConfig } from "../../scripts/pack-config.ts";

export default defineConfig({
  pack: {
    ...libraryPackConfig,
    entry: {
      index: "src/index.ts",
      "glsl/index": "src/glsl/index.ts",
      "wgsl/index": "src/wgsl/index.ts",
    },
    platform: "node",
  },
});
