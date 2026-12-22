import { defineConfig } from "vite-plus";

export default defineConfig({
  run: {
    tasks: {
      build: {
        command:
          "vp run build:ts && vp run build:exports-ts && vp run build:dist && vp run build:exports-js",
        dependsOn: ["@use-gpu/shader#build"],
        cache: false,
      },
    },
  },
});
