import type { LC } from '@use-gpu/live';
import type { ColorLike, VectorLike } from '@use-gpu/core';
import type { ShadowMapLike } from './types';

import { optional, useProp } from '@use-gpu/traits/live';
import { parseBoolean, parseColor, parseNumber, parsePosition, parseVec2, parseVec3 } from '@use-gpu/parse';
import { memo, use, useMemo, useOne } from '@use-gpu/live';

import { useLightContext } from '../providers/light-provider';
import { useMatrixContext } from '../providers/matrix-provider';

import { mat4, vec2, vec3, vec4 } from 'gl-matrix';

import { HEMI_LIGHT, SPOT_LIGHT } from './types';
import { PointHelper } from '../helpers/point-helper';
import { VectorHelper } from '../helpers/vector-helper';
import { ConeHelper } from '../helpers/cone-helper';

const parseOptionalPosition = optional(parsePosition);

export type SpotLightProps = {
  position?: VectorLike,
  direction?: VectorLike,
  color?: ColorLike,
  intensity?: number,
  cutoff?: number,
  fov?: number,
  feather?: number,
  shadowMap?: ShadowMapLike,
  debug?: boolean,
  infinite?: boolean,
};

const DEFAULT_SHADOW_MAP = {
  size: [2048, 2048],
  depth: [0.1, 1000],
  up: [0, 1, 0],

  bias: [0, 1/512, 1/64],
  blur: 4,
  resolution: 0.85,
};

export const SpotLight: LC<SpotLightProps> = memo((props: SpotLightProps) => {

  const position = useProp(props.position, parsePosition);
  const direction = useProp(props.direction, parseOptionalPosition);
  const color = useProp(props.color, parseColor);
  const intensity = useProp(props.intensity, parseNumber, 1);
  const cutoff = Math.pow(useProp(props.cutoff, parseNumber, 0.01), 1/2.2);
  const fov = useProp(props.fov, parseNumber, 180);
  const feather = useProp(props.feather, parseNumber, 0);
  const infinite = useProp(props.infinite, parseBoolean, false);

  const {shadowMap} = props;
  const parent = useMatrixContext();

  const isHemi = fov > 90;

  const [matrix, into, shadow, normal,, far] = useMemo(() => {
    const normal = vec3.create();
    vec3.normalize(normal, (direction ?? [0, 0, -1]) as vec3);

    if (!shadowMap) return [null, null, null, normal, 0, 0];

    const size       = parseVec2(shadowMap.size  ?? DEFAULT_SHADOW_MAP.size);
    const depth      = parseVec2(shadowMap.depth ?? DEFAULT_SHADOW_MAP.depth);
    const bias       = parseVec3(shadowMap.bias  ?? DEFAULT_SHADOW_MAP.bias);
    const up         = parseVec3(shadowMap.up    ?? DEFAULT_SHADOW_MAP.up);
    const blur       = parseNumber(shadowMap.blur ?? DEFAULT_SHADOW_MAP.blur) || 1;
    const resolution = parseNumber(shadowMap.resolution ?? DEFAULT_SHADOW_MAP.resolution);

    const matrix = mat4.create();

    const tangent = vec3.create();
    const bitangent = vec3.create();
    vec3.cross(tangent, normal as vec3, up);

    if (vec3.length(tangent) < 1e-5) {
      vec3.cross(tangent, normal as vec3, [up[1], up[2], up[0]]);
    }

    vec3.normalize(tangent, tangent);
    vec3.cross(bitangent, normal as vec3, tangent);

    if (isHemi) {
      // Hemisphere cubemap is aligned along Y
      mat4.set(matrix,
        bitangent[0], bitangent[1], bitangent[2], 0.0,
        normal[0], normal[1], normal[2], 0.0,
        tangent[0], tangent[1], tangent[2], 0.0,
        position[0], position[1], position[2], 1.0,
      );
    }
    else {
      mat4.set(matrix,
        -tangent[0], -tangent[1], -tangent[2], 0.0,
        -bitangent[0], -bitangent[1], -bitangent[2], 0.0,
        -normal[0], -normal[1], -normal[2], 0.0,
        position[0], position[1], position[2], 1.0,
      );
    }

    if (parent) mat4.multiply(matrix, parent, matrix);

    const into = mat4.create();
    mat4.invert(into, matrix);

    const f = fov / 2 * Math.PI / 180;
    const effectiveTan = (isHemi ? 1 : Math.tan(f)) * 2;
    const unit = vec2.fromValues(
      effectiveTan / size[1],
      1,
    );

    const [near, far] = depth;
    const type = isHemi ? 'hemi' : 'spot';
    const shadow = {type, size, unit, depth, bias, blur, resolution, fov};

    return [matrix, into, shadow, normal, near, far];
  }, [position, direction, shadowMap, parent, fov, isHemi]);

  const light = useMemo(() => {
    const p = vec4.clone(position as any as vec4);
    const n = vec4.clone(normal as any as vec4);
    p[3] = 1;
    n[3] = 0;

    if (parent) {
      vec4.transformMat4(p, p, parent);
      vec4.transformMat4(n, n, parent);
    }

    const f = fov / 2 * Math.PI / 180;
    const itanFov2 = 1 / Math.tan(f);

    const cosFov = Math.cos(f);
    const cosFeather = Math.cos((fov / 2 - feather) * Math.PI / 180);
    const featherRamp = 1 / (cosFeather - cosFov);

    return {
      kind: isHemi ? HEMI_LIGHT : SPOT_LIGHT,
      matrix,
      into,
      position: p,
      normal: n,
      color,
      cutoff,
      intensity,
      shadow,
      opts: vec4.fromValues(cosFov, featherRamp, itanFov2, +infinite),
    };
  }, [matrix, into, position, normal, color, intensity, cutoff, fov, feather, shadow, parent, infinite, isHemi]);

  const useLight = useLightContext();
  useLight(light);

  if (!props.debug) return null;

  const c = useOne(() => [color[0], color[1], color[2], 1], color);

  return [
    use(PointHelper, { position, color: c }),
    use(VectorHelper, { position, direction, color: c, length: far || 100 }),
    use(ConeHelper, { position, direction, angle: fov, color: c, length: far || 100, radial: isHemi }),
  ];
}, 'SpotLight');
