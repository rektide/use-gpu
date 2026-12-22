# Upstream Asks for `use.gpu`

A running log of concrete capabilities we want in `use.gpu` discovered while building `@use-gpu/at3d` — recording not just **what** we want, but **what it enables**.

---

## 1. Interleaved vertex buffers (`byteStride`) in `@use-gpu/gltf`

- **Where:** `packages/gltf/src/gltf-data.ts`
- **Current behavior:** `<GLTFData>` rejects glTF `bufferView` entries whose `byteStride` differs from the tightly packed element size (`byteStride != size not implemented`).
- **The ask:** Support arbitrary `byteStride` / interleaved attribute views when decoding glTF/GLB buffer views (either via strided GPU storage reads or unpacking during buffer upload).
- **What it enables:**
  - Direct, zero-repacking ingestion of standard `.glb` files from the wild (Blender exports, `@gltf-transform/core`'s default `VertexLayout.INTERLEAVED`, Sketchfab, third-party ATProto PDS blobs).
  - Better GPU vertex-fetch cache locality when attributes are interleaved.
  - Smaller `bufferViews` tables in exported `.glb` files.
- **Current workaround:** `@use-gpu/at3d`'s `buildGlb()` sets `WebIO().setVertexLayout(VertexLayout.SEPARATE)` by default ([packages/at3d/src/glb.ts](../packages/at3d/src/glb.ts)).

---

## 2. Extension hooks in `@use-gpu/gltf`

- **Where:** `packages/gltf/src/gltf-data.ts`, `packages/gltf/src/gltf-model.ts`, `packages/gltf/src/gltf-material.ts`, `packages/gltf/src/gltf-node.ts`
- **Current behavior:** `@use-gpu/gltf` handles core glTF 2.0 meshes, nodes, and metallic-roughness PBR materials, with no pluggable extension dispatch for `KHR_*`, `EXT_*`, `OMI_*`, or `VRMC_*`.
- **The ask:** Expose extension hooks/decoders in `<GLTFData>` / `<GLTFModel>` (starting with `KHR_draco_mesh_compression` / `EXT_meshopt_compression`, `KHR_lights_punctual`, `EXT_mesh_gpu_instancing`, `KHR_materials_unlit`, plus generic node/material/document extension callbacks).
- **What it enables:**
  - Loading compressed `.glb` blobs directly in WebGPU — critical for fitting rich geometry under ATProto PDS blob size limits (10MB in `app.at3d.model`).
  - Mapping `EXT_mesh_gpu_instancing` directly onto `@use-gpu/scene`'s `<Instances>` without exploding instanced geometry into duplicate draw calls.
  - Rendering glTF-embedded lights (`KHR_lights_punctual`) and open-metaverse metadata (`OMI_link`, `OMI_physics_*`) cleanly without forking `@use-gpu/gltf`.
- **Current workaround:** Defer Draco/Meshopt compression in v1; represent lights and scene placement in `app.at3d.scene` outside the `.glb`.

---

## 3. Built-in primitive geometry constructors (`cylinder`, `cone`, `torus`, `capsule`)

- **Where:** `packages/workbench/src/primitives/geometry/`
- **Current behavior:** Built-in CPU geometry constructors cover `box`, `sphere`, `plane`, `octahedron`, `aabb`, and `arrow`, but omit `cylinder`, `cone`, `torus`, and `capsule`.
- **The ask:** Add `makeCylinderGeometry`, `makeConeGeometry`, `makeTorusGeometry`, and `makeCapsuleGeometry` returning standard `CPUGeometry` (positions, normals, UVs, indices) alongside `box` / `sphere` / `plane`.
- **What it enables:**
  - 1:1 native rendering of all 7 `app.at3d.scene` inline primitive shapes (`box`, `sphere`, `cylinder`, `cone`, `torus`, `capsule`, `plane`).
  - Shared, well-tested procedural primitives across `@use-gpu/at3d`, CAD/prototyping scenes, and future `use.gpu` declarative scene lexicons without each downstream package rolling its own mesh generators.
- **Current workaround:** Implement the 4 missing primitive builders locally in `@use-gpu/at3d` when building the scene renderer.

---

## 4. Material introspection & GPU capture hooks on `MaterialContext` / `VirtualDraw`

- **Where:** `packages/workbench/src/material/pbr-material.ts`, `packages/workbench/src/providers/material-provider.ts`, `packages/workbench/src/hooks/useDraw.ts`
- **Current behavior:** `<PBRMaterial>` compiles its scalar inputs (`albedo`, `metalness`, `roughness`, `emissive`) and texture maps directly into opaque WGSL closures (`getSurface`, `getFragment`). A `VirtualDraw` intercepted via `VariantContext` only sees linked shader bundles, not the underlying PBR parameters or texture sources. In addition, `getSurface` shaders that call `textureSample()` rely on fragment-stage implicit derivatives and cannot execute directly inside a `@compute` shader.
- **The ask:**
  - Optionally attach lightweight, inspectable material metadata (PBR scalar factors + texture `TextureSource` refs, or a `bakeable` surface entry point using explicit LOD `textureSampleLevel`) onto `MaterialContext` / `VirtualDraw`.
  - Provide or document a first-class geometry/material capture `VariantContext` pattern alongside `Batch` and `Renderer`.
- **What it enables:**
  - Faithful **geometry + material + texture export** from any live `use.gpu` pipeline into `.glb` / `app.at3d.model` / OpenUSD — not just untextured or vertex-colored geometry.
  - Preserving PBR scalar materials (metallic/roughness/emissive) losslessly when baking procedural `use.gpu` scenes, and baking procedural WGSL surface shaders into vertex attributes or UV textures cleanly.
  - Using `use.gpu` as a genuine **3D authoring and baking engine** targeting open interchange formats.
- **Current workaround:** For Option B v1, capture world-space geometry + vertex colors via `links.getVertex` in `@compute`, evaluate non-textured `links.getSurface` where possible, or wrap materials with a capture-aware `<At3dMaterial>` / `MaterialContext` spy.

---

## 5. Acyclic TypeScript project references (`tsc -b`) and clean workspace manifest

- **Where:** `package.json`, `packages/scene/tsconfig.json`, `packages/workbench/tsconfig.json`, `packages/webgpu/tsconfig.json`
- **Current behavior:**
  - `tsc -b` fails with `TS6202` due to a circular TypeScript project reference (`packages/scene` → `packages/workbench` → `packages/webgpu` → `packages/scene`).
  - Root `package.json` lists `"packages/inspect"` twice in `"workspaces"`.
- **The ask:** Break the circular project reference and deduplicate the workspace entry.
- **What it enables:**
  - Single-command incremental `tsc -b` typechecking across the entire monorepo (including new packages like `@use-gpu/at3d`) without needing custom per-package build orchestration scripts.

---

## 6. Pure-CPU subpath exports in `@use-gpu/workbench` (decoupled from `@use-gpu/glyph` WASM)

- **Where:** `packages/workbench/package.json`, `packages/workbench/src/index.ts`, `packages/glyph/src/api.ts`
- **Current behavior:** Importing pure CPU geometry helpers (`makeBoxGeometry`, `makeSphereGeometry`, `makePlaneGeometry`) from `@use-gpu/workbench`'s root barrel eagerly imports `@use-gpu/glyph` (which expects compiled Rust WASM `../pkg/use_gpu_text.js`) and `.wgsl` shader modules.
- **The ask:** Expose pure-CPU subpath exports (e.g. `@use-gpu/workbench/geometry`) or lazy-load `@use-gpu/glyph`'s WASM module.
- **What it enables:**
  - Running fast Node/Vitest unit tests on geometry/scene packages without building Rust WASM or mocking shaders.
  - Smaller browser bundles via tree-shaking when apps only need geometry constructors or non-text workbench pieces.
- **Local fork status:** Implemented locally as `@use-gpu/workbench/geometry` ([packages/workbench/src/geometry.ts](../packages/workbench/src/geometry.ts), [packages/workbench/src/layers/segments.ts](../packages/workbench/src/layers/segments.ts)), consumed by `@use-gpu/map`'s MVT worker and `@use-gpu/at3d`'s primitive builders without `@use-gpu/glyph` WASM, `.wgsl`, or WebGPU runtime imports. Still worth upstreaming to `use.gpu`.

---

## 7. Accept `ArrayBufferView` (`Uint8Array`) in `@use-gpu/gltf` `<GLTFData>`

- **Where:** `packages/gltf/src/gltf-data.ts` (`data instanceof ArrayBuffer` check)
- **Current behavior:** Passing a `Uint8Array` (including subviews from `@gltf-transform/core`, `WebIO.writeBinary`, or `fetch`/PDS blob streams) silently misses the `ArrayBuffer` branch and falls through to `{ json: data }`.
- **The ask:** Accept `ArrayBuffer | ArrayBufferView` in `GLTFDataProps.data` and slice with `byteOffset` / `byteLength` internally.
- **What it enables:**
  - Zero-copy ingestion of `Uint8Array` `.glb` blobs returned by `@gltf-transform/core`, Web Streams, IndexedDB/OPFS caches, and ATProto PDS `getBlob` responses.
- **Current workaround:** `toArrayBuffer(bytes)` helper in [packages/at3d/src/source.ts](../packages/at3d/src/source.ts) copies/slices to an exact-length `ArrayBuffer` before passing to `<GLTFData>`.

---

## 8. Honor glTF `alphaMode` and `alphaCutoff` in `@use-gpu/gltf`

- **Where:** `packages/gltf/src/gltf-material.ts`
- **Current behavior:** `alphaMode` and `alphaCutoff` handling is currently commented out, causing `BLEND` (transparent) and `MASK` (alpha-tested) glTF materials to render opaque.
- **The ask:** Wire `alphaMode` (`OPAQUE` / `MASK` / `BLEND`) and `alphaCutoff` into `<PBRMaterial>` / `<FaceLayer>` pipeline options (`mode: 'transparent'`, `alphaToDiscard`, `blend`).
- **What it enables:**
  - Faithful rendering of glass, foliage, decals, and translucent sculptures imported from `app.at3d.model` `.glb` blobs or exported from Use.GPU scenes with translucent primitives.
- **Current workaround:** Inline `<At3dPrimitive>` handles `opacity < 1` via `mode="transparent" blend="alpha" depthWrite={false}`; glTF transparency awaits upstream support.

---

## 9. Guard `<SpotLight>` `feather = 0` division by zero

- **Where:** `packages/workbench/src/light/spot-light.ts` (`featherRamp = 1 / (cosFeather - cosFov)`)
- **Current behavior:** With default `feather = 0`, `cosFeather === cosFov`, producing `Infinity` in `featherRamp`.
- **The ask:** Clamp or guard `cosFeather - cosFov` against zero (e.g. small epsilon or hard-edge branch when `feather <= 0`).
- **What it enables:**
  - Predictable sharp-edged spotlights without downstream callers needing to know about an internal NaN/`Infinity` edge case.
- **Current workaround:** `<At3dLight>` supplies a small positive `feather` when mapping `app.at3d.scene` spot lights.

---

## 10. Consistent front-face winding vs. normal in `makePlaneGeometry`

- **Where:** `packages/workbench/src/primitives/geometry/plane.ts`
- **Current behavior:** For `axes = 'xy'`, triangles wind clockwise (facing `-Z`) while emitting normal `(0, 0, +1)`, so front-face culling (`side="front"`) hides the lit side of the plane.
- **The ask:** Align `makePlaneGeometry` triangle winding with the emitted normal direction (CCW outward).
- **What it enables:**
  - Rendering `plane` primitives (floors, walls, portals, backdrops) with standard backface culling (`side="front"`) and consistent lighting/shadow bias.
- **Current workaround:** `<At3dPrimitive>` passes `side="both"` for `plane` shapes.

---

## 11. glTF 2.0 `animations[]` & `KHR_animation_pointer` playback bridged to `@use-gpu/frame` `<Animate>`

- **Where:** `packages/gltf/src/types.ts`, `packages/gltf/src/parse.ts`, `packages/gltf/src/gltf-node.ts`, `packages/gltf/src/gltf-material.ts`
- **Current behavior:** `@use-gpu/gltf` ignores glTF `animations[]` entirely (including `app.at3d.model#gltfData.animations` blobs), even though `@use-gpu/frame`'s `<Animate>` already implements multi-track `tracks` interpolation with `EaseQuat` (quaternion SLERP), `EaseNumber`, `linear`, `hold` (`STEP`), and cubic/bezier easing.
- **The ask:**
  - Parse glTF `animations[]` (`samplers` + `channels` targeting node `translation`, `rotation`, `scale`, and `KHR_animation_pointer` targets for material PBR factors & punctual lights).
  - Lower decoded glTF animation channels directly into canonical `@use-gpu/frame` `<Animate>` wrappers around `<GLTFNode>` and `<GLTFMaterial>` (and conversely support a constrained, reversible Use.GPU `<Animate>` subset that exports cleanly to glTF `animations[]`).
- **What it enables:**
  - Playing animated glTF/GLB assets and `app.at3d.model#gltfData.animations` blobs natively in Use.GPU without an external animation runtime.
  - Authoring canonical Use.GPU animations (e.g. spinning/breathing Triforce pieces, orbiting lights, or transitioning a material from dull black → glossy obsidian → glowing gold) and round-tripping them losslessly through glTF 2.0 `.glb` files.
- **Current workaround:** Prototype the constrained reversible `<Animate>` ↔ glTF keyframe encoder/decoder inside `@use-gpu/at3d`.
