# AT3D ↔ Use.GPU Constrained Reversible Animation Specification

This document specifies the **constrained, reversible animation subset** bridging Use.GPU's declarative `<Animate>` component (`@use-gpu/frame`) and standard **glTF 2.0 `animations[]`** (plus the official Khronos **`KHR_animation_pointer`** extension for material and light properties).

The design keeps **Use.GPU's compositional model canonical** while producing standards-compliant `.glb` files that play cleanly in external glTF 2.0 viewers and decode back losslessly into Use.GPU `<Animate>` wrappers.

---

## 1. Architectural Principle: Wrapping vs. Internal Mutation

Use.GPU and glTF 2.0 express animation from opposite ends of the scene graph:

- **glTF 2.0 (`animations[]`)** is *clip-centric and imperative*: each `Animation` contains channels that reach into named/indexed nodes (`target.node` + `target.path`) or JSON Pointer paths (`KHR_animation_pointer`) and mutate their transforms or material factors over time.
- **Use.GPU (`<Animate>`)** is *component-centric and compositional*: `<Animate>` wraps `<Node>` or `<PBRMaterial>` in the Live tree, evaluating keyframed `tracks` on each animation frame and passing updated `position`, `quaternion`, `scale`, `albedo`, `roughness`, `metalness`, or `emissive` props downward via `extend()` (for double-buffered vectors/quaternions) and `mutate()` (for scalars), fenced inside `fence(null, Run)` so only the wrapped subtree re-runs per frame.

### Why we preserve wrapping instead of fighting the reconciler

Trying to imperatively reach into a mounted `<Node>` or `<PBRMaterial>` from a centralized animation ticker would fight Use.GPU's Live reconciler, bypass `useDouble` / `useShaderRef` memoization, and break declarative composition. Instead:

1. **Authoring (Use.GPU → glTF):** Animations are authored against the constrained reversible IR (`ReversibleAnimationClip`) — or directly lifted from `<Animate>` prop objects targeting named `<Node>` and `<PBRMaterial>` instances — and compiled into glTF 2.0 `Animation` channels (`translation`/`rotation`/`scale` + `KHR_animation_pointer` for materials/lights).
2. **Loading (glTF → Use.GPU):** `decodeDocumentAnimations(doc)` / `decodeAnimatedGlb(glb)` reconstructs `ReversibleAnimationClip[]`, and `clipToUseGpuAnimateProps(clip)` lowers each clip into **per-target `<Animate>` prop bundles** keyed by `nodeName` and `materialName`:
   - `lowered.nodes[nodeName]` → spread directly onto `<Animate {...animProps}><Node ... /></Animate>`
   - `lowered.materials[materialName]` → spread directly onto `<Animate {...animProps}><PBRMaterial ... /></Animate>`
3. **Unified clip clock:** Every lowered `<Animate>` wrapper in a clip receives the clip's unified `duration` (max keyframe timestamp across all tracks in the clip) plus matching `loop`/`mirror` flags so all wrappers driven by `useTimeContext()` stay phase-locked on the same loop period without needing imperative coordination.

```tsx
// Node transform wrapper (e.g., Triforce piece spinning + breathing)
<Animate {...lowered.nodes['Power']}>
  <Node position={restPos} quaternion={restRot} scale={restScale}>
    {/* Mesh / Primitive */}
  </Node>
</Animate>

// Material factor wrapper (e.g., dull black -> glossy obsidian -> glowing gold)
<Animate {...lowered.materials['TriforceGold']}>
  <PBRMaterial albedo={restAlbedo} roughness={restRoughness} metalness={restMetalness} emissive={restEmissive}>
    <FaceLayer {...faces} />
  </PBRMaterial>
</Animate>
```

---

## 2. Supported Targets & Prop Mappings

Reversible targeting relies on **unique, non-empty resource names** (`Node.name`, `Material.name`) within a glTF `Document`.

### 2.1 Core glTF 2.0 Node TRS Tracks (`<Node>`)

| Use.GPU `<Node>` Prop | `<Animate>` `types[prop]` | Value Shape | glTF 2.0 `target.path` | Accessor Type | Notes |
| --- | --- | --- | --- | --- | --- |
| `position` | `'number'` | `Vec3` (`[x, y, z]`) | `'translation'` | `VEC3` (`f32`) | Local-space translation; componentwise linear interpolation. |
| `quaternion` | `'quat'` | `Vec4` (`[x, y, z, w]`) | `'rotation'` | `VEC4` (`f32`) | Unit quaternion; shortest-arc SLERP (`EaseQuat` ↔ glTF §3.7.3.1). |
| `scale` | `'number'` | `Vec3` (`[x, y, z]`) | `'scale'` | `VEC3` (`f32`) | Local-space scale factors; componentwise linear interpolation. |

> **Important:** `<Animate>` defaults `types[prop]` to `'number'`. Lowering **must** emit `types.quaternion = 'quat'` so `@use-gpu/frame` uses `EaseQuat` (`quat.slerp`) rather than componentwise `EaseNumber` linear blending.

### 2.2 `KHR_animation_pointer` Material PBR Tracks (`<PBRMaterial>`)

Encoded as glTF 2.0 animation channels with `target.path = "pointer"`, `target.node` omitted, and `target.extensions.KHR_animation_pointer.pointer` set to the RFC 6901 JSON Pointer below (`KHR_animation_pointer` listed in `extensionsUsed`, non-required so static viewers still load geometry & core node animations).

| Use.GPU `<PBRMaterial>` Prop | `<Animate>` `types[prop]` | Value Shape | `KHR_animation_pointer` Path | Accessor Type | Color Space / Range |
| --- | --- | --- | --- | --- | --- |
| `albedo` | `'number'` | `Vec4` (`[r, g, b, a]`) | `/materials/{i}/pbrMetallicRoughness/baseColorFactor` | `VEC4` (`f32`) | Linear RGBA `[0, 1]` |
| `roughness` | `'number'` | `number` | `/materials/{i}/pbrMetallicRoughness/roughnessFactor` | `SCALAR` (`f32`) | `[0, 1]` (`0` = mirror, `1` = matte) |
| `metalness` | `'number'` | `number` | `/materials/{i}/pbrMetallicRoughness/metallicFactor` | `SCALAR` (`f32`) | `[0, 1]` (`0` = dielectric, `1` = metal) |
| `emissive` | `'number'` | `Vec3` (`[r, g, b]`) | `/materials/{i}/emissiveFactor` | `VEC3` (`f32`) | Linear RGB (`>= 0`; matches WGSL `getEmissive() -> vec3<f32>`) |

### 2.3 Planned `KHR_animation_pointer` Light Tracks (`KHR_lights_punctual` ↔ `@use-gpu/workbench` Lights)

Reserved for light-rig animation using the same `KHR_animation_pointer` mechanism (documented here for forward compatibility; node transforms on the light's parent node already cover position and aim direction via core TRS):

| Use.GPU Light Prop | Value Shape | `KHR_animation_pointer` Path | Accessor Type |
| --- | --- | --- | --- |
| `color` | `Vec3` (`[r, g, b]`) | `/extensions/KHR_lights_punctual/lights/{i}/color` | `VEC3` (`f32`) |
| `intensity` | `number` | `/extensions/KHR_lights_punctual/lights/{i}/intensity` | `SCALAR` (`f32`) |
| `range` *(runtime metadata)* | `number` | `/extensions/KHR_lights_punctual/lights/{i}/range` | `SCALAR` (`f32`) |
| `fov` / `feather` *(spot cone)* | `number` (rad ↔ deg) | `/extensions/KHR_lights_punctual/lights/{i}/spot/outerConeAngle` & `innerConeAngle` | `SCALAR` (`f32`) |

---

## 3. Interpolation, Timing & Playback Rules

### 3.1 Keyframe Timestamp Invariants

Every track in the reversible subset MUST satisfy:

1. **Non-empty:** `keyframes.length >= 1` (at least 2 keyframes recommended for motion; 1-keyframe constant glTF samplers are lowered safely to a 2-point hold pair when building `<Animate>` props so `@use-gpu/frame`'s `keyframes[i + 1]` lookup never dereferences `undefined`).
2. **Non-negative finite seconds:** `Number.isFinite(kf.time) && kf.time >= 0`.
3. **Strictly monotonic:** `keyframes[i].time > keyframes[i - 1].time` for all `i >= 1` (no duplicate or backwards timestamps).
4. **Unique target-prop channels per clip:** At most one track per `(targetNodeName, prop)` and per `(targetMaterialName, prop)` inside a single `ReversibleAnimationClip` (matching glTF 2.0's channel uniqueness rule).
5. **Finite values & valid quaternions:** All scalar/vector components must be finite; quaternion keyframes must have non-zero length and are unit-normalized on encode.

### 3.2 Interpolation Modes (`ReversibleEase`)

> **Important:** Use.GPU `<Animate>` defaults to `ease = 'cosine'`. Any lowered `<Animate>` prop object **must** explicitly specify `ease` so glTF `LINEAR` and `STEP` tracks are never silently warped by `<Animate>`'s default.

| Use.GPU `ReversibleEase` | glTF 2.0 Sampler `interpolation` | Wire Representation & Round-Trip Semantics |
| --- | --- | --- |
| `'linear'` | `LINEAR` | **Exact 1:1 lossless.** Direct keyframe values in output accessor. Uses `EaseNumber` (LERP) for scalars/vectors and `EaseQuat` (SLERP) for `quaternion`. |
| `'hold'` | `STEP` | **Exact 1:1 lossless.** Direct keyframe values in output accessor. Holds `a.value` across `[a.time, b.time)` (`easedFraction = 0`). |
| `'cosine'` | `CUBICSPLINE` + `sampler.extras.usegpu.ease = 'cosine'` | **Lossless round-trip + portable glTF fallback.** Encoded as glTF `CUBICSPLINE` with zero in/out tangents (`[0, value, 0]` per keyframe, producing Hermite smoothstep `3u² - 2u³` within `< 0.011` of `0.5 - 0.5 cos(πu)` in external viewers). Decoded back to `ease: 'cosine'` when `extras.usegpu.ease === 'cosine'` (or zero-tangent Hermite). |

When multiple tracks target the **same** node or material with **different** eases (e.g. `position: 'linear'` and `scale: 'hold'`), `clipToUseGpuAnimateProps` sets the group's primary `ease` on `<Animate>` and attaches per-keyframe `ease` overrides (`kf.ease`) on tracks that differ, leveraging `<Animate>`'s `const frameEase = a.ease ?? ease` rule so one `<Animate>` wrapper still suffices.

### 3.3 Looping & Mirroring (`loop`, `mirror`)

Core glTF 2.0 does not define clip playback flags (`loop` / `mirror` / `repeat` / `rest` / `delay` / `speed`).

- **Fidelity tag (`animation.extras.usegpu`):** When `loop !== undefined` or `mirror !== undefined`, `attachClipToDocument` stores:
  ```json
  { "usegpu": { "loop": true, "mirror": false } }
  ```
  on the glTF `Animation`'s `extras`. `decodeDocumentAnimations` restores `loop` and `mirror` losslessly.
- **Mirror unrolling for external viewers (opt-in):** External glTF viewers ignore `extras.usegpu.mirror` and loop forward-only. When targeting third-party viewers with a ping-pong clip, callers may invoke `unrollMirroredClip(clip)` (which appends the time-reversed return half `[0..T] → [0..2T]` with `mirror: false`) before encoding. Unrolling is **opt-in** rather than automatic so default encode→decode stays strictly keyframe-for-keyframe reversible.

### 3.4 Quaternion Shortest-Arc Rule (360° Spins)

Both glTF 2.0 SLERP and Use.GPU `EaseQuat` (`gl-matrix` `quat.slerp`) interpolate along the **shortest arc** on SO(3) (flipping the sign of `q1` if `dot(q0, q1) < 0`):

- A 2-keyframe `0° → 360°` rotation produces **zero motion** because `q(360°) = -q(0°)` represents the identical orientation.
- A 2-keyframe `0° → 180°` step is **axis-ambiguous** (antipodal hemispheres).

**Constraint:** Any rotation exceeding 120° between keyframes MUST be subdivided into steps of **≤ 120°** (recommended: 4 steps of 90° per full 360° turn) with **continuous hemisphere sign** (`dot(q[i], q[i+1]) > 0`).

`makeAxisSpinKeyframes(axis, durationSec, turns = 1, stepsPerTurn = 4)` enforces `stepsPerTurn >= 3` and generates exact unit quaternions `q(k) = [axis * sin(θ_k / 2), cos(θ_k / 2)]`:

- At `stepsPerTurn = 4`, `turns = 1`, `axis = [0, 1, 0]`, `durationSec = 4`:
  - `t = 0`: `[0, 0, 0, 1]` (0°)
  - `t = 1`: `[0, +0.7071, 0, +0.7071]` (90°)
  - `t = 2`: `[0, +1, 0, 0]` (180°)
  - `t = 3`: `[0, +0.7071, 0, -0.7071]` (270°)
  - `t = 4`: `[0, 0, 0, -1]` (360° — same 3D orientation as `t = 0`, seamless under `loop: true`, with `dot(q[i], q[i+1]) = +0.7071 > 0` across every segment).

---

## 4. Explicitly Outside the Reversible Subset

The following Use.GPU `<Animate>` and glTF 2.0 features are **outside** the lossless reversible subset and are explicitly rejected (or require an explicit lossy baking step):

| Feature | Side | Why Outside Reversible Subset | Handling Policy |
| --- | --- | --- | --- |
| Arbitrary render callbacks `<Animate render={(v) => ...}>` | Use.GPU | Arbitrary JS closures cannot be serialized to glTF channels. | Rejected; author data-only prop tracks targeting `<Node>` / `<PBRMaterial>`. |
| `bezier` ease (`bezier: [x1,y1,x2,y2]`) & spatial `knots` / arc-length maps (`automaticKeyframes`) | Use.GPU | Arc-length reparameterized cubic Bézier curves have no exact 1:1 glTF sampler representation. | Rejected in reversible IR; requires explicit dense sampling/baking to `'linear'` keyframes if export is needed. |
| `easeType: 'mat3' \| 'mat4'` | Use.GPU | glTF 2.0 animates decomposed TRS (`translation`/`rotation`/`scale`), never raw 3×3 or 4×4 matrices. | Rejected; decompose to TRS tracks before encoding. |
| `easeType: 'angle'` / Euler rotation tracks (`<Node rotation>`) | Use.GPU | Euler angles suffer gimbal lock and wrap/order mismatches; >120° spins cannot round-trip unambiguously through glTF quaternion channels. | Rejected; convert to shortest-arc-safe `quaternion` keyframes (`makeAxisSpinKeyframes`). |
| Per-keyframe timing offsets (`delay`, `rest`, `speed`, finite `repeat`) | Use.GPU | Not representable in core glTF 2.0 playback semantics without baking a timeline. | Out of core scope (can be layered on runtime playback controls rather than baked into `.glb`). |
| General non-zero-tangent glTF `CUBICSPLINE` samplers | glTF 2.0 | Arbitrary Hermite tangents do not map to Use.GPU's `'linear' \| 'hold' \| 'cosine'` without `automaticKeyframes` conversion or baking. | Rejected by strict `decodeDocumentAnimations` (throws descriptive error); only zero-tangent / `extras.usegpu.ease === 'cosine'` `CUBICSPLINE` samplers decode reversibly. |
| Morph target `weights` & skeletal `Skin` joint animations | glTF 2.0 | `@use-gpu/gltf` does not yet bind morph targets or GPU skinning matrices. | Skipped/rejected cleanly in reversible subset until `@use-gpu/gltf` adds skin/morph pipelines. |

---

## 5. `@gltf-transform/core` Implementation Notes

1. **Custom `KHRAnimationPointer` Extension:** `@gltf-transform/core` 4.x does not ship a built-in `KHR_animation_pointer` extension, so `@use-gpu/at3d` provides a lightweight `KHRAnimationPointer` (`Extension`) + `AnimationPointer` (`ExtensionProperty`) pair.
   - `AnimationPointer` stores a graph `Ref` to the target `Material` alongside the relative property path (e.g. `pbrMetallicRoughness/baseColorFactor`), so `write()` always resolves the current `materialIndexMap` index dynamically even if materials are reordered.
   - Any `WebIO` / `NodeIO` reading `.glb` files with material animations must register `[KHRAnimationPointer]` (handled automatically by `decodeAnimatedGlb` and `createAnimatedGlbIO`).
2. **`prune()` & `dedup()` Ordering Caveats:**
   - `@gltf-transform/functions`'s `prune()` disposes any `AnimationChannel` whose `targetNode` is `null` (which is true for all `KHR_animation_pointer` channels!). Therefore, geometry optimization (`weld` / `dedup` / `prune`) MUST run **before** `attachClipToDocument()`, or `prune()` must exclude `PropertyType.ANIMATION`.
   - `@gltf-transform/functions`'s `dedup()` merges materials with identical initial factors even if their names differ unless `{ keepUniqueNames: true }` is passed. `encodeAnimatedGlb` automatically passes `{ keepUniqueNames: true }` when material tracks are present so independently animated materials with identical resting factors (e.g. multiple dull-black pieces awakening at different times) remain distinct.
3. **Separate Buffer Views:** Like `buildGlb`, `encodeAnimatedGlb` defaults to `VertexLayout.SEPARATE` so every generated `.glb` loads cleanly in `@use-gpu/gltf`'s `<GLTFData>` without interleaved `byteStride` errors.
