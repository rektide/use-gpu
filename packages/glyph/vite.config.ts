import { defineConfig } from "vite-plus";
import { libraryPackConfig } from "../../scripts/pack-config.ts";

export default defineConfig({
  pack: {
    ...libraryPackConfig,
    entry: ["src/index.ts", "src/sdf.ts"],
    deps: {
      neverBundle: [/^[^./]/, /^\.\.\/pkg\//],
    },
  },
});
