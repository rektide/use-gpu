import fs from "node:fs";
import path from "node:path";

const EXPORTS_JSON = "./src/exports.json";
const PACKAGE_JSON = "./package.json";
const TARGET = "./src";

const writeToTarget = (target: string, data: string) => {
  const dir = path.dirname(target);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(target, data);
};

// Write out empty index.ts, only direct imports supported
const INDEX_TS = "export const Empty = {}; export default Empty;\n";
writeToTarget(path.join(TARGET, "index.ts"), INDEX_TS);

// Update workspace exports and ESM publishConfig in package.json (only write if changed)
const EXPS = JSON.parse(fs.readFileSync(EXPORTS_JSON, "utf8")) as Record<string, string>;
const current = fs.readFileSync(PACKAGE_JSON, "utf8");
const PKG = JSON.parse(current) as Record<string, any>;

const devExports: Record<string, string> = { ".": "./src/index.ts" };
const publishExports: Record<string, { types: string; import: string }> = {
  ".": {
    types: "./dist/index.d.ts",
    import: "./dist/index.js",
  },
};

for (const k of Object.keys(EXPS).sort()) {
  devExports[`./${k}`] = `./${EXPS[k]}`;
  publishExports[`./${k}`] = {
    types: `./dist/${k}.d.ts`,
    import: `./dist/${k}.js`,
  };
}

PKG.main = "./src/index.ts";
PKG.files = ["dist", "README.md"];
PKG.exports = devExports;
PKG.publishConfig = {
  access: "public",
  main: "./dist/index.js",
  types: "./dist/index.d.ts",
  exports: publishExports,
};

const next = `${JSON.stringify(PKG, null, 2)}\n`;
if (next !== current) {
  fs.writeFileSync(PACKAGE_JSON, next);
}
