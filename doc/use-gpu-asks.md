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
