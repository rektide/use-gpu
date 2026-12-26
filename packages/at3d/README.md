# @use-gpu/at3d

Bidirectional `use.gpu` ↔ `app.at3d.*` (AT Protocol 3D) bridge:

- **Typed schemas & numeric validation** for `app.at3d.scene`, `app.at3d.model`, and `app.at3d.avatar`, aligned with `at3d.app`'s draft schemas and Bryan Newbold's ATProto `number` proposal (plain finite JSON numbers with canonical CBOR `int64` / `float64` rules).
- **GLB 2.0 builder & scene normalizer** powered by `@gltf-transform/core` + `@gltf-transform/functions`, verified directly against `@use-gpu/gltf`.
- **Import (`at3d` → `use.gpu`) & Export (`use.gpu` → `at3d`):** Composing and baking between live `use.gpu` pipelines and portable `app.at3d.*` + `.glb` assets.
- **Six-axis inspection:** [`NavigatorCameraMotion`](./src/navigator-camera.ts) integrates SpaceNavigator input into `OrbitCamera` props. Run `pnpm dev:navigator` from the repository root with the sibling `at3d-tile` checkout. See [the flight lab and camera contract](../../doc/consumer/at3d-tile.md).
