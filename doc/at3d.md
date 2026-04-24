# at3d + use.gpu findings

This note turns the initial nebulous goal into a concrete integration shape: load `app.at3d.*` records, normalize them into renderer-facing entities, and render them declaratively with `use.gpu`.

## Scope and source of truth

- at3d currently exposes lexicon data via live endpoints, not a public source repo discovered in the local archive: [`app.at3d.scene`](https://at3d.app/lexicons/app/at3d/scene.json), [`app.at3d.model`](https://at3d.app/lexicons/app/at3d/model.json), [`app.at3d.avatar`](https://at3d.app/lexicons/app/at3d/avatar.json).
- The underlying Lexicon schema model is defined in `@atproto/lexicon` in `bluesky-social/atproto`: [`packages/lexicon/src/types.ts#L103-L116`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L103-L116), [`packages/lexicon/src/types.ts#L124-L130`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L124-L130), [`packages/lexicon/src/types.ts#L171-L199`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L171-L199), [`packages/lexicon/src/types.ts#L309-L315`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L309-L315), [`packages/lexicon/src/types.ts#L418-L427`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L418-L427).
- `use.gpu` source links below use the canonical GitHub mirror used for referencing: [`iamwilhelm/use.gpu`](https://github.com/iamwilhelm/use.gpu).

## What the at3d lexicons already encode

From the live lexicon endpoints:

- `app.at3d.scene` contains environment-level data: `objects`, `lights`, `audio`, `portals`, `skybox`, `physics`, `spawnPoint`, and tags/license metadata ([`scene.json`](https://at3d.app/lexicons/app/at3d/scene.json)).
- `scene.objects[]` support either `modelRef` (AT URI to model record) or inline primitive shape/material, plus transform and physics mode ([`scene.json`](https://at3d.app/lexicons/app/at3d/scene.json)).
- `app.at3d.model` supports model data variants (`gltf`, `vrm`, `splat`, `external`) with blob constraints and metadata ([`model.json`](https://at3d.app/lexicons/app/at3d/model.json)).
- `app.at3d.avatar` supports `parametric`, `gltf`, and `vrm` appearance unions plus optional LOD variants ([`avatar.json`](https://at3d.app/lexicons/app/at3d/avatar.json)).

Lexicon semantics that matter for adapter design:

- `ref`/`union` are first-class and should remain explicit through normalization ([`bluesky-social/atproto` `packages/lexicon/src/types.ts#L103-L119`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L103-L119)).
- binary payloads are typed as `blob` with optional MIME constraints and size caps ([`bluesky-social/atproto` `packages/lexicon/src/types.ts#L124-L130`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L124-L130)).
- record root must be `type: record` and uses `record: lexObject` ([`bluesky-social/atproto` `packages/lexicon/src/types.ts#L309-L315`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L309-L315)).
- string formats include `at-uri`, useful for strongly validating `modelRef`/`worldRef` style fields ([`bluesky-social/atproto` `packages/lexicon/src/types.ts#L36-L48`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L36-L48)).

## What use.gpu already gives us for this

- Declarative scene graph primitives already exist: `Scene`, `Node`, `Mesh`, `Instances`, `Primitive` ([`iamwilhelm/use.gpu` `packages/scene/README.md#L15-L20`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/scene/README.md#L15-L20)).
- Node-level transform composition is built in (position/rotation/quaternion/scale/matrix) ([`iamwilhelm/use.gpu` `packages/scene/src/node.ts#L14-L45`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/scene/src/node.ts#L14-L45)).
- Transform composition calls `quat.fromEuler(...)`, so adapter unit handling for rotation is important ([`iamwilhelm/use.gpu` `packages/scene/src/lib/compose.ts#L22-L41`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/scene/src/lib/compose.ts#L22-L41), [`iamwilhelm/use.gpu` `packages/parse/src/parse.ts#L192-L199`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/parse/src/parse.ts#L192-L199)).
- GLTF loading/rendering path is direct (`GLTFData` + `GLTFModel`) ([`iamwilhelm/use.gpu` `packages/gltf/src/gltf-data.ts#L18-L26`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/gltf/src/gltf-data.ts#L18-L26), [`iamwilhelm/use.gpu` `packages/gltf/src/gltf-model.ts#L20-L55`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/gltf/src/gltf-model.ts#L20-L55), [`iamwilhelm/use.gpu` `packages/app/src/pages/geometry/gltf.tsx#L83-L91`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/app/src/pages/geometry/gltf.tsx#L83-L91)).
- Lighting components are declarative and map cleanly from lexicon light records: ambient, point, directional, dome, plus environment mapping ([`iamwilhelm/use.gpu` `packages/workbench/src/light/index.ts#L1-L6`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/light/index.ts#L1-L6), [`iamwilhelm/use.gpu` `packages/workbench/src/light/ambient-light.ts#L13-L33`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/light/ambient-light.ts#L13-L33), [`iamwilhelm/use.gpu` `packages/workbench/src/light/point-light.ts#L17-L24`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/light/point-light.ts#L17-L24), [`iamwilhelm/use.gpu` `packages/workbench/src/light/directional-light.ts#L20-L27`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/light/directional-light.ts#L20-L27), [`iamwilhelm/use.gpu` `packages/workbench/src/light/dome-light.ts#L14-L20`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/light/dome-light.ts#L14-L20), [`iamwilhelm/use.gpu` `packages/workbench/src/light/environment.ts#L40-L52`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/light/environment.ts#L40-L52)).
- Built-in primitive geometry constructors exist for at least box/sphere/plane ([`iamwilhelm/use.gpu` `packages/workbench/src/primitives/geometry/box.ts#L13-L20`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/primitives/geometry/box.ts#L13-L20), [`iamwilhelm/use.gpu` `packages/workbench/src/primitives/geometry/sphere.ts#L16-L24`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/primitives/geometry/sphere.ts#L16-L24), [`iamwilhelm/use.gpu` `packages/workbench/src/primitives/geometry/plane.ts#L11-L16`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/primitives/geometry/plane.ts#L11-L16)).

## Proposed integration shape

Use a two-step declarative adapter:

1. **Lexicon records -> normalized entities**
2. **Entities -> use.gpu components**

```ts
type At3dRenderEntity =
  | {
      kind: "model"
      id: string
      transform: { position?: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] }
      modelRef: string
    }
  | {
      kind: "primitive"
      id: string
      transform: { position?: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] }
      shape: "box" | "sphere" | "plane" | "cylinder" | "cone" | "torus" | "capsule"
      material?: { color?: string; roughness?: number; metalness?: number; opacity?: number }
    }

type At3dLightEntity = {
  kind: "light"
  lightType: "ambient" | "point" | "spot" | "directional" | "hemisphere"
  color?: string
  intensity?: number
  transform?: { position?: [number, number, number]; rotation?: [number, number, number] }
}
```

Entity to component mapping:

- `model` -> `<Node>` + `<GLTFData url=...>{gltf => <GLTFModel gltf={gltf} />}</GLTFData>`
- `primitive` -> `<Node>` + generated CPU geometry + `<Mesh shaded />`
- `light` -> light component chosen from `lightType`

## Important mismatches to resolve explicitly

1. **Rotation units**
   - `app.at3d.scene` describes rotation in radians ([`scene.json`](https://at3d.app/lexicons/app/at3d/scene.json)).
   - `use.gpu` scene composition path uses `quat.fromEuler(...)` in a way that is typically degree-oriented in this stack; do an explicit radians-to-degrees conversion in the adapter ([`iamwilhelm/use.gpu` `packages/scene/src/lib/compose.ts#L22-L41`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/scene/src/lib/compose.ts#L22-L41)).

2. **Primitive coverage mismatch**
   - at3d inline primitives include `cylinder`, `cone`, `torus`, `capsule` in addition to basic shapes ([`scene.json`](https://at3d.app/lexicons/app/at3d/scene.json)).
   - use.gpu built-ins (in this referenced mirror) directly expose `box`, `sphere`, `plane` constructors, so unsupported shapes need custom geometry adapters ([`iamwilhelm/use.gpu` `packages/workbench/src/primitives/geometry/box.ts#L13-L20`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/primitives/geometry/box.ts#L13-L20), [`iamwilhelm/use.gpu` `packages/workbench/src/primitives/geometry/sphere.ts#L16-L24`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/primitives/geometry/sphere.ts#L16-L24), [`iamwilhelm/use.gpu` `packages/workbench/src/primitives/geometry/plane.ts#L11-L16`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/primitives/geometry/plane.ts#L11-L16)).

3. **Model format coverage mismatch**
   - at3d model unions include `gltf`, `vrm`, `splat`, and `external` ([`model.json`](https://at3d.app/lexicons/app/at3d/model.json)).
   - `use.gpu` has a direct GLTF pathway; treat non-GLTF formats as follow-on adapters.

4. **Scene semantics beyond rendering**
   - `audio`, `portals`, and `physics` belong to runtime systems around the renderer, not strictly to scene graph draw calls ([`scene.json`](https://at3d.app/lexicons/app/at3d/scene.json)).

## Recommended MVP

- Parse and validate `app.at3d.scene` into a strict internal entity graph.
- Implement object + light rendering first (GLTF models + supported inline primitives).
- Treat `audio`/`portals`/`physics` as metadata outputs in MVP (no runtime behavior yet).
- Add adapter assertions for `modelRef`/`primitive` exclusivity and transform defaults.
- Keep a compatibility report in dev mode (unsupported shape/light/model type warnings) to guide lexicon/runtime convergence.

## References

- at3d live lexicons: [`app.at3d.scene`](https://at3d.app/lexicons/app/at3d/scene.json), [`app.at3d.model`](https://at3d.app/lexicons/app/at3d/model.json), [`app.at3d.avatar`](https://at3d.app/lexicons/app/at3d/avatar.json)
- AT Protocol Lexicon implementation:
  - [`bluesky-social/atproto` `packages/lexicon/README.md#L1-L4`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/README.md#L1-L4)
  - [`bluesky-social/atproto` `packages/lexicon/src/types.ts#L36-L48`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L36-L48)
  - [`bluesky-social/atproto` `packages/lexicon/src/types.ts#L103-L130`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L103-L130)
  - [`bluesky-social/atproto` `packages/lexicon/src/types.ts#L171-L199`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L171-L199)
  - [`bluesky-social/atproto` `packages/lexicon/src/types.ts#L309-L315`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L309-L315)
  - [`bluesky-social/atproto` `packages/lexicon/src/types.ts#L418-L427`](https://github.com/bluesky-social/atproto/blob/main/packages/lexicon/src/types.ts#L418-L427)
- use.gpu references:
  - [`iamwilhelm/use.gpu` `packages/scene/README.md#L15-L20`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/scene/README.md#L15-L20)
  - [`iamwilhelm/use.gpu` `packages/scene/src/node.ts#L14-L45`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/scene/src/node.ts#L14-L45)
  - [`iamwilhelm/use.gpu` `packages/scene/src/lib/compose.ts#L22-L41`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/scene/src/lib/compose.ts#L22-L41)
  - [`iamwilhelm/use.gpu` `packages/parse/src/parse.ts#L192-L199`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/parse/src/parse.ts#L192-L199)
  - [`iamwilhelm/use.gpu` `packages/gltf/src/gltf-data.ts#L18-L26`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/gltf/src/gltf-data.ts#L18-L26)
  - [`iamwilhelm/use.gpu` `packages/gltf/src/gltf-model.ts#L20-L55`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/gltf/src/gltf-model.ts#L20-L55)
  - [`iamwilhelm/use.gpu` `packages/app/src/pages/geometry/gltf.tsx#L83-L91`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/app/src/pages/geometry/gltf.tsx#L83-L91)
  - [`iamwilhelm/use.gpu` `packages/workbench/src/light/index.ts#L1-L6`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/light/index.ts#L1-L6)
  - [`iamwilhelm/use.gpu` `packages/workbench/src/light/ambient-light.ts#L13-L33`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/light/ambient-light.ts#L13-L33)
  - [`iamwilhelm/use.gpu` `packages/workbench/src/light/point-light.ts#L17-L24`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/light/point-light.ts#L17-L24)
  - [`iamwilhelm/use.gpu` `packages/workbench/src/light/directional-light.ts#L20-L27`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/light/directional-light.ts#L20-L27)
  - [`iamwilhelm/use.gpu` `packages/workbench/src/light/dome-light.ts#L14-L20`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/light/dome-light.ts#L14-L20)
  - [`iamwilhelm/use.gpu` `packages/workbench/src/light/environment.ts#L40-L52`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/light/environment.ts#L40-L52)
  - [`iamwilhelm/use.gpu` `packages/workbench/src/primitives/geometry/box.ts#L13-L20`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/primitives/geometry/box.ts#L13-L20)
  - [`iamwilhelm/use.gpu` `packages/workbench/src/primitives/geometry/sphere.ts#L16-L24`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/primitives/geometry/sphere.ts#L16-L24)
  - [`iamwilhelm/use.gpu` `packages/workbench/src/primitives/geometry/plane.ts#L11-L16`](https://github.com/iamwilhelm/use.gpu/blob/master/packages/workbench/src/primitives/geometry/plane.ts#L11-L16)
