export const libraryPackConfig = {
  format: ["esm"] as ["esm"],
  outDir: "dist",
  clean: true,
  sourcemap: true,
  fixedExtension: false,
  platform: "neutral" as const,
  target: "es2022",
  deps: {
    neverBundle: true as const,
  },
  dts: {
    generator: "tsrs" as const,
  },
};
