import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["./transpile2ts.ts"],
  publicDir: false,
  clean: true,
  minify: false,
  format: ["esm"],
});
