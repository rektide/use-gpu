import { defaultServerConditions, defineConfig } from "vite-plus";
import { libraryPackConfig } from "./scripts/pack-config.ts";

export default defineConfig({
  resolve: {
    conditions: ["@use-gpu/source", ...defaultServerConditions],
  },
  ssr: {
    resolve: {
      conditions: ["@use-gpu/source", ...defaultServerConditions],
      externalConditions: ["@use-gpu/source", ...defaultServerConditions],
    },
  },
  test: {
    server: {
      deps: {
        inline: [/^@use-gpu\//],
      },
    },
  },
  defaultPackage: {
    dev: "./packages/app",
    build: "./packages/app",
    preview: "./packages/app",
  },
  pack: {
    workspace: ["packages/*"],
    ...libraryPackConfig,
  },
  fmt: {},
  check: {
    // Formatting is intentionally scoped to first-party/fork-owned paths
    // so upstream files are not reformatted.
    fmt: false,
  },
  lint: {
    plugins: ["typescript", "unicorn", "oxc"],
    ignorePatterns: [
      "build/**",
      "dist/**",
      "packages/*/dist/**",
      "packages/shader/bin/**",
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
        command: "TSRS_FAST=1 tsrs --noEmit",
      },
      "typecheck:at3d": {
        command: "TSRS_FAST=1 tsrs --noEmit -p packages/at3d/tsconfig.json",
      },
      "lint:packages": {
        command: "vp lint packages",
      },
      "fmt:check": {
        command:
          "vp fmt --check packages/at3d/src packages/at3d/scripts scripts/pack-config.ts vite.config.ts packages/app/vite.config.ts packages/shader/vite.config.ts packages/shader/scripts/vite.config.ts packages/glyph/vite.config.ts packages/map/vite.config.ts packages/wgsl/vite.config.ts packages/wgsl/scripts/exports-ts.ts packages/wgsl/scripts/exports-js.ts packages/workbench/src/geometry.ts packages/workbench/src/layers/segments.ts",
      },
      verify: {
        command: "true",
        cache: false,
        dependsOn: ["typecheck", "typecheck:at3d", "lint:packages", "fmt:check"],
      },
    },
  },
});
