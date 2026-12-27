/**
 * `<At3dLight>` — maps a `NormalizedLightEntity` onto Use.GPU's native light
 * primitives (`AmbientLight`, `PointLight`, `DirectionalLight`, `SpotLight`,
 * `DomeLight`).
 */

import type { LC } from "@use-gpu/live";

import { memo, use } from "@use-gpu/live";
import {
  AmbientLight,
  DirectionalLight,
  type DirectionalLightProps,
  DomeLight,
  PointLight,
  SpotLight,
} from "@use-gpu/workbench";

import type { NormalizedLightEntity } from "../types";
import { eulerRadToLightDirection, hasNonZeroVec3, radiansToFovDeg } from "./light-utils";

export { eulerRadToLightDirection, radiansToFovDeg } from "./light-utils";

export type At3dLightProps = {
  light: NormalizedLightEntity;
  /** Viewer-selected shadow volume and resolution for a shadow-casting directional light. */
  directionalShadowMap?: DirectionalLightProps["shadowMap"];
};

export const At3dLight: LC<At3dLightProps> = memo((props: At3dLightProps) => {
  const { light } = props;
  const { lightType, color, intensity, transform, angle } = light;
  const { position, rotationRad } = transform;

  switch (lightType) {
    case "ambient":
      return use(AmbientLight, {
        color,
        intensity,
      });

    case "point":
      return use(PointLight, {
        position,
        color,
        intensity,
      });

    case "directional": {
      const hasRotation = hasNonZeroVec3(rotationRad);
      const hasPosition = hasNonZeroVec3(position);
      const direction = hasRotation
        ? eulerRadToLightDirection(rotationRad)
        : hasPosition
          ? undefined
          : eulerRadToLightDirection(rotationRad);

      return use(DirectionalLight, {
        position,
        ...(direction ? { direction } : {}),
        shadowMap: light.castShadow ? props.directionalShadowMap : undefined,
        color,
        intensity,
      });
    }

    case "spot": {
      const direction = eulerRadToLightDirection(rotationRad);
      const fov = radiansToFovDeg(angle);
      const feather = Math.min(5, fov / 4);
      return use(SpotLight, {
        position,
        direction,
        color,
        intensity,
        fov,
        feather,
      });
    }

    case "hemisphere": {
      const direction = hasNonZeroVec3(rotationRad)
        ? eulerRadToLightDirection(rotationRad)
        : ([0, -1, 0] as [number, number, number]);

      return use(DomeLight, {
        direction,
        zenith: color,
        horizon: color,
        intensity,
      });
    }
  }
}, "At3dLight");
