import type { LiveComponent, PropsWithChildren } from '@use-gpu/live';
import type { TraitProps } from '@use-gpu/traits';

import { combine, makeUseTrait } from '@use-gpu/traits/live';
import { provide, useDouble, useOne, useMemo } from '@use-gpu/live';
import { QueueReconciler, RangeContext } from '@use-gpu/frame';
import { useCombinedMatrix, MatrixContext } from '@use-gpu/2d-canvas';

import { composeTransform } from '../util/compose';
import { swizzleMatrix } from '../util/swizzle';
import { mat3 } from 'gl-matrix';

import { AxesTrait, ObjectTrait } from '../traits';

const {signal} = QueueReconciler;
const makeMat3 = () => mat3.create();

const Traits = combine(AxesTrait, ObjectTrait);
const useTraits = makeUseTrait(Traits);

export type CartesianProps = PropsWithChildren<TraitProps<typeof Traits>>;

export const Cartesian: LiveComponent<CartesianProps> = (props: CartesianProps) => {
  const {
    children,
  } = props;

  const {
    range: g, axes: a,
    position: p, scale: s, rotation: r, matrix: m,
  } = useTraits(props);

  const [swapMatrix] = useDouble(makeMat3);
  const composed = useOne(makeMat3);

  const matrix = useMemo(() => {
    const x = g[0][0];
    const y = g[1][0];
    const dx = (g[0][1] - x) || 1;
    const dy = (g[1][1] - y) || 1;

    const matrix = swapMatrix();
    mat3.set(matrix,
      2/dx, 0, 0,
      0, 2/dy, 0,

      -(2*x+dx)/dx,
      -(2*y+dy)/dy,
      1,
    );

    // Swizzle output axes
    if (a !== 'xy') {
      swizzleMatrix(composed, a);
      mat3.multiply(matrix, composed, matrix);
    }

    // Then apply transform (so these are always relative to the world basis, not the internal basis)
    if (p || r || s || m) {
      composeTransform(composed, p, r, s, m);
      mat3.multiply(matrix, composed, matrix);
    }

    return matrix;
  }, [g, a, p, r, s, m, composed, swapMatrix]);

  const combined = useCombinedMatrix(matrix);

  return [
    signal(),
    provide(MatrixContext, combined,
      provide(RangeContext, g,
        children ?? []
      )
    )
  ];
};
