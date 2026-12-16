/**
 * Pure light math helpers shared by `<At3dLight>` and unit tests.
 *
 * Kept separate from `@use-gpu/workbench` imports so pure Node/Vitest tests
 * can run without pulling in WebGPU / WGSL / Rust-WASM modules.
 */

import { radiansToDegrees } from "../scene";
import type { Vec3 } from "../types";

const EPS = 1e-15;

function cleanZero(n: number): number {
  return Object.is(n, -0) || Math.abs(n) < EPS ? 0 : n;
}

/**
 * Rotate default light forward vector `[0, 0, -1]` by XYZ Euler radians
 * (`Rx(rx) * Ry(ry) * Rz(rz)`), matching Use.GPU's `composeTransform`
 * intrinsic `'xyz'` Euler order.
 */
export function eulerRadToLightDirection(rotationRad: Vec3): Vec3 {
  const [rx, ry] = rotationRad;
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);

  return [cleanZero(-sy), cleanZero(sx * cy), cleanZero(-cx * cy)];
}

/**
 * Convert an `app.at3d.scene` spot light cone half-angle in radians (matching
 * glTF / Three.js `angle`, e.g. `Math.PI / 4` = 45° half-angle) into a Use.GPU
 * `<SpotLight fov>` full-cone angle in degrees, clamped to `[1, 180]`.
 */
export function radiansToFovDeg(angleRad: number): number {
  const fullDeg = radiansToDegrees(angleRad) * 2;
  return Math.min(180, Math.max(1, fullDeg));
}

export function hasNonZeroVec3(v: Vec3): boolean {
  return v[0] !== 0 || v[1] !== 0 || v[2] !== 0;
}
