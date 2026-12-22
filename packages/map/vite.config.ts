import { defineConfig } from "vite-plus";
import { libraryPackConfig } from "../../scripts/pack-config.ts";

export default defineConfig({
  pack: [
    {
      ...libraryPackConfig,
      entry: ["src/index.ts"],
      clean: false,
    },
    {
      ...libraryPackConfig,
      entry: {
        "worker/worker": "src/worker/worker.js",
      },
      clean: false,
      dts: false,
    },
  ],
});
