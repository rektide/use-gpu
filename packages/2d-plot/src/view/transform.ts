import type { LiveComponent, PropsWithChildren, DeferredCall } from '@use-gpu/live';
import type { TraitProps } from '@use-gpu/traits';

import { combine, makeUseTrait } from '@use-gpu/traits/live';
import { provide, useDouble, useOne, useMemo } from '@use-gpu/live';
import { QueueReconciler } from '@use-gpu/frame';

import { MatrixContext, useCombinedMatrix, useNoCombinedMatrix } from '@use-gpu/2d-canvas';

import { composeTransform } from '../util/compose';
import { swizzleMatrix } from '../util/swizzle';
import { mat3 } from 'gl-matrix';

import { AxesTrait, ObjectTrait } from '../traits';

const makeMat3 = () => mat3.create();

const Traits = combine(AxesTrait, ObjectTrait);
const useTraits = makeUseTrait(Traits);

export type TransformProps = PropsWithChildren<TraitProps<typeof Traits>>;

export const Transform: LiveComponent<TransformProps> = (props: TransformProps) => {
  const {
    children,
  } = props;

  if (!children) return;

  const {
    axes: a,
    position: p, scale: s, rotation: r, matrix: m,
  } = useTraits(props);

  const [swapMatrix] = useDouble(makeMat3);
  const composed = useOne(makeMat3);

  const matrix = useMemo(() => {

    const matrix = swapMatrix();

    // Swizzle output axes (and reinitialize matrix)
    swizzleMatrix(matrix, a);

    // Then apply transform (so these are always relative to the world basis, not the internal basis)
    if (m) {
      mat3.multiply(matrix, m, matrix);
    }
    if (p || r || q || s) {
      composeTransform(composed, p, r, q, s);
      mat3.multiply(matrix, composed, matrix);
    }

    return matrix;
  }, [a, p, r, q, s, m, composed, swapMatrix]);

  const isArray = Array.isArray(children);

  const combined = useCombinedMatrix(matrix);
  return provide(MatrixContext, combined, children);
};
