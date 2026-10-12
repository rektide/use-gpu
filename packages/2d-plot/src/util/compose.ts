import type { VectorLike } from '@use-gpu/core';
import { vec2, mat3 } from 'gl-matrix';

const makeComposeTransform = () => {

  const m = mat3.create();
  const p = vec2.create();
  const s = vec2.create();

  return (
    transform: mat3,
    position?: VectorLike | null,
    rotation?: number | null,
    scale?: VectorLike | null,
    matrix?: VectorLike | null,
  ) => {

    if (position != null) vec2.copy(p, position as any);
    else vec2.zero(p);

    if (scale != null) vec2.copy(s, scale as any);
    else vec2.set(s, 1, 1);

    mat3.identity(transform);
    mat3.translate(transform, transform, p);
    mat3.rotate(transform, transform, (rotation || 0) * Math.PI / 180);
    mat3.scale(transform, transform, s);

    if (matrix != null) mat3.multiply(transform, matrix as mat3, transform);
  }
}

export const composeTransform = makeComposeTransform();
