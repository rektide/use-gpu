# Black Triangle (`app.at3d.*` baseline fixture)

The infamous "black triangle" — our minimal on-disk `app.at3d.model` + `app.at3d.scene` test artifact for building viewer load strategies and ATProto publish tooling.

## Files

| File | Purpose | Size |
| --- | --- | --- |
| `triangle.glb` | Thin obsidian triangle prism (8 flat-shaded faces, metallic `0.65`, roughness `0.16` so rim light catches its facets) | 1860 bytes |
| `flat-black-triangle.glb` | Literal 1-triangle matte `#000000` byte-minimal GLB baseline | 972 bytes |
| `awakening.glb` | Reversible animated GLB: Y-axis spin + dull black → glossy obsidian → glowing gold via `KHR_animation_pointer` | 4468 bytes |
| `model.json` | `app.at3d.model` record for `triangle.glb` (`at://did:plc:local/app.at3d.model/black-triangle`) | — |
| `scene.json` | `app.at3d.scene` placing `triangle.glb` with ambient + directional + grazing rim point light | — |

Generated deterministically by `~/src/usegpu-at3d/packages/at3d/scripts/generate-scene-fixtures.ts`.
