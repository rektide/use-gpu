import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv, type Connect, type Plugin } from "vite-plus";
import wasm from "vite-plugin-wasm";
import wgslRollup from "@use-gpu/wgsl-loader/rollup";

const appDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(appDir, "../..");
const publicDir = path.resolve(repoRoot, "public");
const distDir = path.resolve(repoRoot, "dist");

const CONTENT_TYPES: Record<string, string> = {
  ".bin": "application/octet-stream",
  ".css": "text/css; charset=utf-8",
  ".exr": "image/x-exr",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".hdr": "image/vnd.radiance",
  ".html": "text/html; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".ktx2": "image/ktx2",
  ".mjs": "text/javascript; charset=utf-8",
  ".mvt": "application/vnd.mapbox-vector-tile",
  ".otf": "font/otf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".vox": "application/octet-stream",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".wgsl": "text/plain; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function wgslPlugin(minify: boolean): Plugin {
  const inner = wgslRollup({
    exclude: [/node_modules/, /packages\/wgsl/],
    minify,
  });

  return {
    name: "@use-gpu/wgsl-loader",
    enforce: "pre",
    transform(source, id) {
      const cleanId = id.split("?")[0];
      if (!cleanId.endsWith(".wgsl")) return null;
      return inner.transform(source, cleanId) ?? null;
    },
  };
}

/**
 * `mikktspace` was built with an older wasm-bindgen that creates a circular
 * ES module import between `mikktspace_module_bg.js` and `mikktspace_module_bg.wasm`.
 * Rewrite it to fetch and instantiate the wasm URL explicitly, matching at3d-tile.
 */
function fixMikktspaceWasmPlugin(): Plugin {
  return {
    name: "fix-mikktspace-wasm-circular-init",
    enforce: "pre",
    transform(code, id) {
      const cleanId = id.split("?")[0];
      if (cleanId.endsWith("/mikktspace/dist/module/mikktspace_module.js")) {
        return {
          code: `export * from "./mikktspace_module_bg.js";`,
          map: null,
        };
      }
      if (cleanId.endsWith("/mikktspace/dist/module/mikktspace_module_bg.js")) {
        const replaced = code.replace(
          /import \* as wasm from ['"]\.\/mikktspace_module_bg\.wasm['"];?/,
          `import __mikktWasmUrl from "./mikktspace_module_bg.wasm?url";\nlet wasm;`,
        );
        return {
          code: `${replaced}\nconst __mikktRes = await fetch(__mikktWasmUrl);\nconst __mikktInst = await WebAssembly.instantiate(await __mikktRes.arrayBuffer(), {\n  "./mikktspace_module_bg.js": { __wbindgen_string_new, __wbindgen_rethrow },\n});\nwasm = __mikktInst.instance.exports;\n`,
          map: null,
        };
      }
      return null;
    },
  };
}

function createExtraAssetMiddleware(extraAssetDir: string): Connect.NextHandleFunction {
  const resolvedRoot = path.resolve(extraAssetDir);
  const rootPrefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : `${resolvedRoot}${path.sep}`;

  return async (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }

    const rawUrl = req.url ?? "/";
    const pathname = rawUrl.split("?")[0];
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      next();
      return;
    }

    const relPath = decoded.replace(/^\/+/, "");
    if (!relPath) {
      next();
      return;
    }

    // Preserve Webpack contentBase precedence: public/ wins over AT3D_ASSET_DIR.
    const publicCandidate = path.resolve(publicDir, relPath);
    if (publicCandidate.startsWith(`${publicDir}${path.sep}`)) {
      try {
        const publicInfo = await stat(publicCandidate);
        if (publicInfo.isFile()) {
          next();
          return;
        }
      } catch {
        // Not in public/, fall through to extraAssetDir.
      }
    }

    const candidate = path.resolve(resolvedRoot, relPath);
    if (!candidate.startsWith(rootPrefix)) {
      next();
      return;
    }

    try {
      const info = await stat(candidate);
      if (!info.isFile()) {
        next();
        return;
      }

      const ext = path.extname(candidate).toLowerCase();
      res.statusCode = 200;
      res.setHeader("content-type", CONTENT_TYPES[ext] ?? "application/octet-stream");
      res.setHeader("content-length", String(info.size));
      if (req.method === "HEAD") {
        res.end();
        return;
      }

      const stream = createReadStream(candidate);
      stream.on("error", next);
      stream.pipe(res);
    } catch {
      next();
    }
  };
}

function extraAssetDirPlugin(extraAssetDir: string | null, base: string): Plugin | null {
  if (!extraAssetDir) return null;
  const middleware = createExtraAssetMiddleware(extraAssetDir);
  const mountPath = base.startsWith("/") ? base : "/";
  return {
    name: "at3d-extra-asset-dir",
    configureServer(server) {
      server.middlewares.use(mountPath, middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(mountPath, middleware);
    },
  };
}

function stubUnusedWorkerGlyphPlugin(): Plugin {
  return {
    name: "stub-unused-worker-use-gpu-glyph",
    enforce: "pre",
    resolveId(id) {
      if (id === "@use-gpu/glyph" || id.startsWith("@use-gpu/glyph/")) {
        return "\0virtual:use-gpu-glyph-worker-stub";
      }
      return null;
    },
    load(id) {
      if (id === "\0virtual:use-gpu-glyph-worker-stub") {
        return `
export const RustText = () => { throw new Error("@use-gpu/glyph is unavailable in worker bundles."); };
export const packStrings = () => { throw new Error("@use-gpu/glyph is unavailable in worker bundles."); };
export const glyphToSDF = () => { throw new Error("@use-gpu/glyph is unavailable in worker bundles."); };
export const glyphToRGBA = () => { throw new Error("@use-gpu/glyph is unavailable in worker bundles."); };
export const rgbaToSDF = () => { throw new Error("@use-gpu/glyph is unavailable in worker bundles."); };
export const padRectangle = () => { throw new Error("@use-gpu/glyph is unavailable in worker bundles."); };
export default {};
`;
      }
      return null;
    },
  };
}

export default defineConfig(({ command, mode, isPreview }) => {
  const isDevServer = command === "serve" && !isPreview;
  const nodeEnv = isDevServer
    ? "development"
    : mode === "development"
      ? "development"
      : "production";
  const env = loadEnv(mode, repoRoot, "");
  const extraAssetDir = process.env.AT3D_ASSET_DIR
    ? path.resolve(process.env.AT3D_ASSET_DIR)
    : null;
  const port = Number(process.env.PORT || 8777);
  const base = process.env.VITE_BASE ?? (isDevServer ? "/" : "/demo/");

  const plugins: Plugin[] = [fixMikktspaceWasmPlugin(), wasm(), wgslPlugin(!isDevServer)];
  const extraAssets = extraAssetDirPlugin(extraAssetDir, base);
  if (extraAssets) plugins.push(extraAssets);

  return {
    root: appDir,
    base,
    publicDir,
    envDir: repoRoot,
    appType: "spa",
    plugins,
    oxc: {
      jsx: {
        // packages/app mixes @use-gpu/live JSX and React JSX in separate files;
        // classic runtime binds each file to its own imported `React`.
        runtime: "classic",
        pragma: "React.createElement",
        pragmaFrag: "React.Fragment",
      },
    },
    define: {
      "process.env.NODE_ENV": JSON.stringify(nodeEnv),
      "process.env.MAPBOX_TOKEN": JSON.stringify(
        env.MAPBOX_TOKEN ?? process.env.MAPBOX_TOKEN ?? "",
      ),
    },
    optimizeDeps: {
      exclude: ["@use-gpu/glyph", "mikktspace"],
    },
    worker: {
      // packages/map/src/mvtiles.ts constructs a classic Worker (`new Worker(new URL(...))`).
      // Its worker imports geometry helpers from @use-gpu/workbench, whose barrel re-exports
      // @use-gpu/glyph (side-effectful wasm-pack init with top-level await, invalid in IIFE).
      // Stub @use-gpu/glyph only inside the worker build where it is unused.
      plugins: () => [stubUnusedWorkerGlyphPlugin()],
    },
    server: {
      port,
      fs: {
        allow: extraAssetDir ? [repoRoot, extraAssetDir] : [repoRoot],
      },
    },
    preview: {
      port,
    },
    build: {
      outDir: distDir,
      emptyOutDir: true,
      target: "es2022",
      sourcemap: false,
      rolldownOptions: {
        output: {
          // Keep component/function names readable in Use.GPU's live inspector.
          keepNames: true,
        },
      },
    },
    run: {
      tasks: {
        build: {
          command: "vp run build:wgsl && vp run build:app",
          dependsOn: ["@use-gpu/shader#build", "@use-gpu/wgsl#build", "@use-gpu/glyph#build"],
          cache: false,
        },
      },
    },
  };
});
