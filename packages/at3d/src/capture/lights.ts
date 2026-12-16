/**
 * Convert captured Use.GPU `Light` descriptors (from `LightContext`) back into
 * portable `app.at3d.scene` light inputs (`BundleLightInput`).
 */

import type { BundleLightInput } from "../scene";
import type { Vec3 } from "../types";

/** Mirror of `@use-gpu/workbench`'s light kind enum (kept standalone for pure Node tests). */
export const USEGPU_LIGHT_KIND = {
  AMBIENT: 0,
  DOME: 1,
  DIRECTIONAL: 2,
  POINT: 3,
  HEMI: 4,
  SPOT: 5,
} as const;

/** Structural subset of `@use-gpu/workbench`'s `Light` descriptor. */
export type CapturedUseGpuLight = {
  kind: number;
  position?: ArrayLike<number> | null;
  normal?: ArrayLike<number> | null;
  color?: ArrayLike<number> | null;
  opts?: ArrayLike<number> | null;
  intensity?: number | null;
  shadow?: { fov?: number } | null;
};

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Convert `[r, g, b]` linear/unit floats `[0, 1]` to `#rrggbb` hex string. */
export function rgbToHex(color?: ArrayLike<number> | null): string {
  if (!color || color.length < 3) return "#ffffff";
  const r = Math.round(clamp01(color[0]) * 255)
    .toString(16)
    .padStart(2, "0");
  const g = Math.round(clamp01(color[1]) * 255)
    .toString(16)
    .padStart(2, "0");
  const b = Math.round(clamp01(color[2]) * 255)
    .toString(16)
    .padStart(2, "0");
  return `#${r}${g}${b}`;
}

/**
 * Compute XYZ Euler rotation `[rx, ry, 0]` in radians such that rotating the
 * default forward vector `(0, 0, -1)` yields the given unit direction vector.
 *
 * Exact inverse of `eulerRadToLightDirection` in `components/light-utils.ts`
 * (since `Rx(rx) * Ry(ry) * (0, 0, -1)` -> `(-sin(ry), sin(rx)*cos(ry), -cos(rx)*cos(ry))`
 * when composed in XYZ order `q = qx * qy * qz`).
 */
export function lightDirectionToEulerRad(direction: Vec3): Vec3 {
  const len = Math.hypot(direction[0], direction[1], direction[2]);
  if (len < 1e-6 || !Number.isFinite(len)) return [0, 0, 0];

  const dx = direction[0] / len;
  const dy = direction[1] / len;
  const dz = direction[2] / len;

  // Under composeTransform XYZ order:
  // v' = Rx(rx) * Ry(ry) * (0, 0, -1)
  // Ry(ry) * (0, 0, -1) = (-sin(ry), 0, -cos(ry))
  // Rx(rx) * (-sin(ry), 0, -cos(ry)) = (-sin(ry), sin(rx)*cos(ry), -cos(rx)*cos(ry))
  const clampedSinRy = Math.max(-1, Math.min(1, -dx));
  const ry = Math.asin(clampedSinRy);
  const cosRy = Math.cos(ry);

  let rx = 0;
  if (Math.abs(cosRy) > 1e-6) {
    rx = Math.atan2(dy / cosRy, -dz / cosRy);
  }

  return [Object.is(rx, -0) ? 0 : rx, Object.is(ry, -0) ? 0 : ry, 0];
}

/**
 * Convert Use.GPU `Light` entries intercepted from `LightContext` into
 * `app.at3d.scene` `BundleLightInput[]`.
 */
export function convertUseGpuLights(lights: readonly CapturedUseGpuLight[]): BundleLightInput[] {
  const out: BundleLightInput[] = [];

  for (const light of lights) {
    const color = rgbToHex(light.color);
    const intensity =
      typeof light.intensity === "number" && Number.isFinite(light.intensity)
        ? Math.max(0, light.intensity)
        : 1;
    const castShadow = Boolean(light.shadow);

    switch (light.kind) {
      case USEGPU_LIGHT_KIND.AMBIENT:
        out.push({
          lightType: "ambient",
          color,
          intensity,
        });
        break;

      case USEGPU_LIGHT_KIND.DOME:
        out.push({
          lightType: "hemisphere",
          color,
          intensity,
        });
        break;

      case USEGPU_LIGHT_KIND.POINT: {
        const position: Vec3 = light.position
          ? [light.position[0] || 0, light.position[1] || 0, light.position[2] || 0]
          : [0, 0, 0];
        out.push({
          lightType: "point",
          color,
          intensity,
          transform: { position },
          castShadow,
        });
        break;
      }

      case USEGPU_LIGHT_KIND.DIRECTIONAL: {
        const pos = light.position
          ? ([light.position[0] || 0, light.position[1] || 0, light.position[2] || 0] as Vec3)
          : undefined;
        // DirectionalLight stores direction pointing toward the light in `position` or `normal`
        const dirVec: Vec3 = light.normal
          ? [-(light.normal[0] || 0), -(light.normal[1] || 0), -(light.normal[2] || 0)]
          : pos
            ? [-pos[0], -pos[1], -pos[2]]
            : [0, -1, 0];
        out.push({
          lightType: "directional",
          color,
          intensity,
          transform: {
            ...(pos ? { position: pos } : {}),
            rotation: lightDirectionToEulerRad(dirVec),
          },
          castShadow,
        });
        break;
      }

      case USEGPU_LIGHT_KIND.SPOT:
      case USEGPU_LIGHT_KIND.HEMI: {
        const position: Vec3 = light.position
          ? [light.position[0] || 0, light.position[1] || 0, light.position[2] || 0]
          : [0, 0, 0];
        const dirVec: Vec3 = light.normal
          ? [light.normal[0] || 0, light.normal[1] || 0, light.normal[2] || 0]
          : [0, -1, 0];

        // SpotLight stores cos(halfAngle) in opts[0] (or degrees in shadow.fov)
        let angle = Math.PI / 4;
        if (light.shadow?.fov && Number.isFinite(light.shadow.fov)) {
          angle = (light.shadow.fov * Math.PI) / 180 / 2;
        } else if (
          light.opts &&
          typeof light.opts[0] === "number" &&
          Number.isFinite(light.opts[0])
        ) {
          const cosVal = Math.max(-1, Math.min(1, light.opts[0]));
          angle = Math.acos(cosVal);
        }

        out.push({
          lightType: "spot",
          color,
          intensity,
          transform: {
            position,
            rotation: lightDirectionToEulerRad(dirVec),
          },
          castShadow,
          angle,
        });
        break;
      }

      default:
        break;
    }
  }

  return out;
}
