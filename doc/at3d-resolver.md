# ATProto `at3d` Resolver — Design Notes, Hypotheses & Handoff

This document captures open questions, goals, and hypotheses for building a full AT Protocol network resolver for `app.at3d.*` records.

**v1 scope decision:** Keep `@use-gpu/at3d`'s initial loader focused on **local / pre-downloaded assets** (sample `app.at3d.scene` / `app.at3d.model` JSON + `.glb` files and in-memory `At3dBundle`s) so we can iterate cleanly on scene composition, rendering, and `use.gpu` → `at3d` baking without conflating them with ATProto network resolution, caching, and trust policy.

---

## 1. What the resolver actually needs to do

Given an entry point such as `at://<did-or-handle>/app.at3d.scene/<rkey>`:

1. **Resolve identity** (`handle` → `did` → DID document → PDS service endpoint).
2. **Fetch the scene record** (`com.atproto.repo.getRecord`) and normalize it via `normalizeAt3dScene()`.
3. **Collect dependencies** — every unique `modelRef` (`at://<did>/app.at3d.model/<rkey>`), plus optional `skybox.cubemap`, `audio[].source`, `thumbnail`, or `avatar` records.
4. **Fetch referenced model records** (potentially hosted on *different* users' PDSes than the scene!).
5. **Fetch & verify binary blobs** (`com.atproto.sync.getBlob` using `{ did, cid }` from each `AtProtoBlobRef`, or handle `externalData` URLs under explicit policy).
6. **Hand back a clean `At3dBundle` (or streaming handle)** to the renderer so rendering stays completely decoupled from networking.

---

## 2. Open ATProto questions to ponder before building it

### Identity, PDS discovery, and browser CORS
- Direct browser resolution of `did:plc` (`plc.directory`) and arbitrary user PDS endpoints raises CORS, rate-limit, and latency questions (a scene referencing 15 models across 8 PDSes shouldn't stall for 15 sequential handshakes).
- **Hypothesis:** Design `At3dResolver` around a tiny pluggable transport interface (`resolveDid`, `getRecord`, `getBlob`) so we can back it with:
  - A **local/fixture map** (v1 default, zero network)
  - **Direct PDS / `plc.directory`** (zero-trust, works anywhere CORS allows)
  - **Edge/microcosm/Slingshot-style read-through cache or AppView** (fast fan-out + CORS normalization for browser apps)

### Blob integrity & persistent caching
- ATProto blob refs carry a CID (`ref.$link`), whereas our local `At3dBundle` currently uses deterministic `blob-<sha256>` keys.
- On the real network, blobs are content-addressed (CIDv1 `raw` + `sha2-256` multihash): once fetched and hash-verified, a `.glb` blob is **immutable forever**.
- **Hypothesis:** Content-addressed blobs are ideal for an **OPFS or Cache API / IndexedDB persistent store** keyed by CID, with deduplication across scenes and automatic integrity verification before handing bytes to `@use-gpu/gltf`.

### Mutability vs. version pinning (`at-uri` vs. `strongRef`)
- `app.at3d.scene`'s `modelRef` is currently a plain `at-uri` (`at://did/app.at3d.model/rkey`) without a record CID.
- That means a scene automatically picks up upstream edits to a referenced model — awesome for collaborative/living worlds, risky if an artist changes scale/orientation or deletes a model used in someone else's gallery!
- **Questions:**
  - Should our resolver expose resolved `{ uri, cid }` snapshots so authors/remixes can inspect or pin versions?
  - How should missing/deleted `modelRef`s degrade in the renderer (placeholder bounding-box / warning indicator in `CompatibilityIssue[]` rather than crashing the whole scene)?

### Untrusted content, privacy & WebGPU resource budgets
- Rendering arbitrary user-authored ATProto scenes in WebGPU is running untrusted geometry on the user's GPU:
  - `app.at3d.model` allows up to 10MB per `.glb` (15MB VRM, 50MB splats) and `app.at3d.scene` allows up to 512 objects.
  - Even a small compressed `.glb` (especially with Draco/Meshopt) can expand into millions of triangles or huge textures and OOM a browser tab.
  - `externalData` URIs leak visitor IPs to third-party servers unless explicitly opted into or proxied.
- **Hypothesis:** The resolver should enforce configurable **resource budgets** (max total bytes, max objects, max decoded vertices/triangles, explicit `allowExternalUrls: false` default) and verify `sha256` when `externalData.sha256` is present.

### Numeric encoding & Lexicon evolution
- `@use-gpu/at3d` uses finite JSON `number` values aligned with `at3d.app`'s draft schemas and Bryan Newbold's October 2026 **`number` proposal** (`classifyCborNumber` / `assertValidCborFloat` in [packages/at3d/src/numeric.ts](../packages/at3d/src/numeric.ts)).
- Until PDSes and relays widely ship native `number` / DAG-CBOR float support, publishing live records to existing PDSes remains an open protocol integration point to track against the IETF ATProto WG / DASL experiments.
- Also worth watching: whether `app.at3d.*` publishes on-network `com.atproto.lexicon.schema` records via DNS `_lexicon` authority resolution.

### Live reactive worlds: Jetstream / Firehose → Use.GPU Live
- **Exciting hypothesis:** Unlike static glTF viewers, `use.gpu`'s Live reconciler is already reactive and incremental.
- If the resolver optionally exposes an observable / subscription hook backed by **ATProto Jetstream** (filtering on a scene's DID/rkey and its referenced model DIDs), editing an `app.at3d.scene` or `app.at3d.model` record on a PDS can hot-update the live WebGPU scene in place — only re-reconciling the changed `<Node>` or `<GLTFData>` fiber!

### Multi-format & future `use.gpu` Lexicon horizon
- `app.at3d.model` is a union of `gltf`, `vrm`, `splat`, and `external`. Keeping the resolver focused on fetching `{ record, bytes }` (not parsing geometry) lets us plug in format-specific decoders later:
  - `.glb` / `.gltf` → `@use-gpu/gltf` (and `@gltf-transform/core` for editing/baking)
  - `.splat` / `.ksplat` / `.spz` → `@loaders.gl/splats`, `polysmelt` (WASM), or `moderu`
  - `OMI_*` / rich graph editing → `@gltf-transform/extensions` or `gltf_kun`
  - **Future `use.gpu` procedural Lexicon** → declarative transform stacks, parametric dataflows, and WGSL `@link` modules that link to a baked `app.at3d.model` `.glb` fallback so non-`use.gpu` clients still see the exact world.

---

## 3. Suggested minimal resolver interface to keep v1 compatible with the future

```ts
export type ResolvedModelAsset = {
  uri: AtUri;
  cid?: string;
  record: At3dModelRecord;
  /** Binary payload when `format === 'gltf'` (or resolved external GLB). */
  glb?: Uint8Array;
};

export type At3dAssetSource = {
  getScene(uri: AtUri): Promise<{ uri: AtUri; cid?: string; record: At3dSceneRecord }>;
  getModel(uri: AtUri): Promise<ResolvedModelAsset>;
};
```

In v1, a tiny `createBundleAssetSource(bundle: At3dBundle)` and `createStaticAssetSource(manifest)` satisfy this interface with zero networking, while leaving the exact seam where a real PDS/Jetstream resolver plugs in later.
