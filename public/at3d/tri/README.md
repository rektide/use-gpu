# Triforce (`app.at3d.*` shared-model & animation playground)

Experiments built around a single golden triangle model (`triforce-piece.glb`) placed three times via shared `modelRef` (`Power`, `Wisdom`, `Courage`), plus a reversible animated GLB prototype (`triforce-animated.glb`).

## Files

| File | Purpose | Size |
| --- | --- | --- |
| `triforce-piece.glb` | Single extruded metallic-gold equilateral triangle (`at://did:plc:local/app.at3d.model/triforce-piece`) | 1892 bytes |
| `triforce-animated.glb` | 3-node animated GLB (`Power`, `Wisdom`, `Courage`) with individual Y-axis 360° spin + breathing together/apart + golden emissive pulse (`KHR_animation_pointer`) | 5484 bytes |
| `model.json` | `app.at3d.model` record for `triforce-piece.glb` | — |
| `scene.json` | `app.at3d.scene` placing **3 objects sharing one `modelRef`** + warm gold/forest lighting | — |

## Experiment roadmap

1. **Shared `modelRef` loading:** Deduplicate 3 scene objects pointing at 1 `.glb` blob.
2. **Reversible Use.GPU `<Animate>` ↔ glTF `animations[]`:**
   - Each piece spinning independently on its vertical (Y) axis (split quaternion SLERP keyframes).
   - Pieces breathing together into the unified Triforce and drifting apart (`translation`).
   - Orbiting golden point light around the trio.
3. **Material awakening (`KHR_animation_pointer`):** Transitioning from empty dull black → glossy obsidian → glowing gold (`baseColorFactor`, `roughnessFactor`, `metallicFactor`, `emissiveFactor`).
4. **Future glade scene:** Golden forest clearing with light shafts streaking through.

Generated deterministically by `~/src/usegpu-at3d/packages/at3d/scripts/generate-scene-fixtures.ts`.
