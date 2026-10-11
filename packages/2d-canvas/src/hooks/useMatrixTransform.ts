import type { DataBounds } from '@use-gpu/core';
import type { TransformContextProps, TransformBounds, MatrixRefs } from '../providers/transform-provider';

import { useCallback, useDouble, useMemo, useOne, useVersion, useNoCallback, useNoDouble, useNoOne, useNoVersion } from '@use-gpu/live';
import { useMatrixContext, useNoMatrixContext } from '../providers/matrix-provider';

import { vec2, mat3 } from 'gl-matrix';

const NO_MATRIX = mat3.create();

const makeMat3 = () => mat3.create();

export const useCombinedMatrix = (
  matrix?: mat3 | null,
): mat3 | null => {
  const parent = useMatrixContext();
  const version = useVersion(parent) + useVersion(matrix);
  const [swapMatrix] = useDouble(makeMat3);

  return useOne(
    () => {
      if (!matrix) return parent;
      return parent ? mat3.multiply(swapMatrix(), parent, matrix) : matrix;
    },
    version
  );
};

export const useNoCombinedMatrix = () => {
  useNoMatrixContext();
  useNoVersion();
  useNoVersion();
  useNoDouble();
  useNoOne();
};

export const useMatrixBounds = (
  matrix: mat4,
): TransformBounds | null => {
  const refs = useOne(() => ({
    bounds: { center: vec2.create(), radius: 0, min: vec2.create(), max: vec2.create() } as DataBounds,
    matrix,
    scale2: vec2.create(),
    scale: 0,
  }));

  useOne(() => {
    const {scale2} = refs;
    scale2[0] = Math.hypot(matrix[0], matrix[1]);
    scale2[1] = Math.hypot(matrix[3], matrix[4]);
    refs.matrix = matrix;
    refs.scale = Math.max(Math.abs(scale2[0]), Math.abs(scale2[1]));
  }, matrix);

  const getBounds = useCallback((b: DataBounds) => {
    const {matrix, bounds, scale} = refs;
    const {min, max, center} = bounds;

    vec2.transformMat3(center as any, b.center as any, matrix);
    const r = bounds.radius = scale * b.radius;

    vec3.set(min as vec2, -r, -r);
    vec3.add(min as vec2, min as vec2, center as vec2);

    vec3.set(max as vec2, r, r, r);
    vec3.add(max as vec2, max as vec2, center as vec2);

    // Bounds checking is ephemeral so return same object every time
    return bounds;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return getBounds;
}

export const useNoMatrixBounds = () => {
  useNoOne();
  useNoOne();
  useNoCallback();
};
