import { recommended as effectRecommended } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "vite-plus";

export default defineConfig({
  defaultPackage: {
    dev: "./packages/app",
    build: "./packages/app",
    preview: "./packages/app",
  },
  fmt: {},
  check: {
    // Formatting is intentionally scoped to first-party/fork-owned paths
    // so upstream files are not reformatted.
    fmt: false,
  },
  lint: {
    extends: [effectRecommended],
    plugins: ["typescript", "unicorn", "oxc"],
    ignorePatterns: [
      "build/**",
      "dist/**",
      "examples/**",
      "rust/**",
      "scripts/**",
      "packages/glyph/pkg/**",
      "**/*.wgsl.ts",
      "**/*.wasm.d.ts",
      "packages/shader/src/glsl/grammar/*.ts",
      "packages/shader/src/wgsl/grammar/*.ts",
      "packages/shader/src/wgsl/highlight/wgsl.ts",
    ],
    options: {
      typeAware: true,
    },
    rules: {
      "no-unused-expressions": "off",
      "typescript/ban-ts-comment": "off",
      "typescript/no-explicit-any": "off",
      "typescript/no-inferrable-types": "off",
      "typescript/no-empty-function": "off",
      "typescript/no-unsafe-function-type": "off",
    },
  },
  run: {
    tasks: {
      typecheck: {
        command: "TSRS_FAST=1 effect-tsgo tsrs --noEmit",
      },
      "typecheck:at3d": {
        command: "TSRS_FAST=1 effect-tsgo tsrs --noEmit -p packages/at3d/tsconfig.json",
      },
      "lint:packages": {
        command: "effect-tsgo vp lint packages",
      },
      "fmt:check": {
        command:
          "vp fmt --check packages/at3d/src packages/at3d/scripts vite.config.ts packages/app/vite.config.ts",
      },
      verify: {
        command: "true",
        cache: false,
        dependsOn: ["typecheck", "typecheck:at3d", "lint:packages", "fmt:check"],
      },
    },
  },
});
