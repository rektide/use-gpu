---
type: Guide
title: Inspect AT3D exhibits with a SpaceNavigator
description: How AT3D Tile drives the Use.GPU camera from six held input axes, and how to try the live experiment.
resource: /doc/consumer/at3d-tile.md
status: active
generated: { by: "model:openai/gpt-6.3-astra", at: 2026-12-26 }
sources:
  - resource: "opencode://ses_d4b8e5df4ffeLWutGgTZhASjjQ"
    title: Integrated the input instrument, woodland kit, live preview and shadowed export in Chromium
  - resource: "opencode://ses_d4b8bd7bcffeshT3LQI4akv5re"
    title: Implemented and verified the motion integrator, Live frame scheduling and mouse handoff
  - resource: /packages/at3d/src/navigator-camera.ts
    title: Orbit motion and command semantics
  - resource: "file:///home/rektide/src/at3d-tile/src/renderer/navigator-camera.ts"
    title: AT3D Tile camera fiber and DOM integration
  - resource: "file:///home/rektide/src/at3d-tile/src/shrine/assembly.ts"
    title: One mesh source for progressive display and portable GLB
---

# Inspect AT3D exhibits with a SpaceNavigator

With `usegpu-at3d/` and `at3d-tile/` checked out side by side, run
`pnpm dev:navigator` from the Use.GPU root. It opens the sibling studio's
`/?navigator` experiment. Select **Demo loop** for a repeatable sweep and hold,
or use the local Linux input path with a USB `046d:c626` SpaceNavigator.
The [studio guide](file:///home/rektide/src/at3d-tile/README.md#spacenavigator)
covers controls, model loading, and running the instrument without a GPU.

AT3D Tile consumes local `file:` package **builds**. After changing the camera,
run `pnpm -C packages/at3d build` here, then `pnpm install` in `../at3d-tile`
and restart Vite with `--force` to refresh its optimized dependencies.

## Reuse the camera

[`NavigatorCameraMotion`](../../packages/at3d/src/navigator-camera.ts) is available from
`@use-gpu/at3d` and the DOM-free `@use-gpu/at3d/core`. Give it a home pose and
feed it **absolute deflections**, not position deltas. Use one monotonic clock
in milliseconds for commands and frames.

```ts
import { NavigatorCameraMotion, type NavigatorAxes } from "@use-gpu/at3d/core";

const camera = new NavigatorCameraMotion({
  radius: 6.2, bearing: 0.38, pitch: 0.34, roll: 0, target: [0, 0.65, 0],
});

function input(axes: NavigatorAxes, speed = 1, reset = false) {
  if (camera.command({ axes, speed, reset }, performance.now())) requestCameraFrame();
}

function renderCamera() {
  const pose = camera.advance(performance.now());
  if (camera.moving) requestCameraFrame();
  return pose; // OrbitCamera props, angles in radians
}
```

`requestCameraFrame` stands for the host's coalescing frame request. In
[AT3D Tile's camera rig](file:///home/rektide/src/at3d-tile/src/renderer/navigator-camera.ts)
it is `LoopContext`'s request for this camera fiber. Releasing all axes requests
one last frame and hands the last pose back to mouse orbit. No model load or
scene update is needed per sample.

Native axes are X right, Y toward the operator, Z down, then rotations about
those axes. The rig pans in the current screen plane, dollies about a pivot,
and pitches, rolls and yaws in the rotated frame. The 6% dead zone and nonlinear
gain apply to camera motion only. This lets the instrument show small signals
without drifting the view. Send six zeros on stop; silence means **hold**.
`reset: true` restores the home pose before applying the new held state.

The [motion tests](../../packages/at3d/src/navigator-camera.test.ts) cover
frame-rate independence, taps between frames, rolled pan and crossings of the
poles. The [consumer browser test](file:///home/rektide/src/at3d-tile/tests/navigator-camera.mjs)
checks rendered movement, release, mouse handoff, reset pixels and load count.

## Woodland Shrine: the same pieces live and baked

The [woodland kit](file:///home/rektide/src/at3d-tile/docs/woodland-shrine.md)
supplies `shrinePieces()` to `buildGlb`, or a stepped factory to
[`At3dGeneratedModel`](../../packages/at3d/src/components/at3d-generated-model.ts).
The [Live story](file:///home/rektide/src/at3d-tile/stories/Shrine.stories.ts)
keeps the camera and renderer mounted across generator restarts. Each run owns
its own iterator. In the lab, changing dimensions aborts the previous export.

The scene records a directional key with `castShadow`. The viewer supplies
`directionalShadowMap` to `At3dScene` and enables `shadows` on the surrounding
`Pass`. The volume and resolution belong to the viewer; the downloadable GLB
contains the geometry and materials, while the AT3D tile carries the scene
lighting and viewer.
