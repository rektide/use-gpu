# @use-gpu/at3d

Bidirectional `use.gpu` ↔ `app.at3d.*` (AT Protocol 3D) bridge:

- **Typed schemas & numeric validation** for `app.at3d.scene`, `app.at3d.model`, and `app.at3d.avatar`, aligned with `at3d.app`'s draft schemas and Bryan Newbold's ATProto `number` proposal (plain finite JSON numbers with canonical CBOR `int64` / `float64` rules).
- **GLB 2.0 builder & scene normalizer** powered by `@gltf-transform/core` + `@gltf-transform/functions`, verified directly against `@use-gpu/gltf`.
- **Import (`at3d` → `use.gpu`) & Export (`use.gpu` → `at3d`):** Composing and baking between live `use.gpu` pipelines and portable `app.at3d.*` + `.glb` assets.
- **Six-axis inspection:** [`NavigatorCameraMotion`](./src/navigator-camera.ts) integrates SpaceNavigator input into `OrbitCamera` props. Run `pnpm dev:navigator` from the repository root with the sibling `at3d-tile` checkout. See [the flight lab and camera contract](../../doc/consumer/at3d-tile.md).

## Compose, preview and export meshes

`CapturedMeshSource` accepts arrays and synchronous or asynchronous iterables. Given `base` and `tread` meshes and a `rim(signal)` generator, compose pieces in draw order with `yield*`:

```ts
import { buildGlb, type CapturedMesh } from "@use-gpu/at3d/core";
import { At3dGeneratedModel } from "@use-gpu/at3d";
import { use } from "@use-gpu/live";

function* stairs(): Generator<CapturedMesh> {
  for (let i = 0; i < 4; i++) {
    yield { ...tread, name: `step-${i}`, translation: [0, i * 0.2, -i * 0.4] };
  }
}

async function* plinth(signal: AbortSignal): AsyncGenerator<CapturedMesh> {
  yield base;
  yield* stairs();
  yield* rim(signal);
}

const Preview = () => use(At3dGeneratedModel, { source: plinth });
const { signal } = new AbortController();
const { glb, metadata } = await buildGlb(plinth(signal), { signal });
```

Preview and export each need a fresh iterator. Live renders batches under the current transform; keep `source` stable across renders (use `useCallback` for parameterized factories). Replacing it or unmounting aborts the factory signal and requests iterator cleanup. Pass that signal to any pending I/O so generator `finally` blocks can run promptly. `onError` receives preview failures; without it, rendering throws.
