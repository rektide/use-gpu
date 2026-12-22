import fs from "node:fs";
import path from "node:path";

const TARGET_DIST = "./dist";

const writeToTarget = (target: string, data: string) => {
  const dir = path.dirname(target);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(target, data);
};

// Write out empty index.js and index.d.ts; only direct shader imports are supported.
writeToTarget(
  path.join(TARGET_DIST, "index.js"),
  "export const Empty = {}; export default Empty;\n",
);
writeToTarget(
  path.join(TARGET_DIST, "index.d.ts"),
  "export declare const Empty: Record<string, never>; export default Empty;\n",
);
