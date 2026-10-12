import type { LiveComponent } from '@use-gpu/live';
import type { TraitProps } from '@use-gpu/traits/live';
import type { XY } from '@use-gpu/core';

import { makeUseTrait, shouldEqual, sameShallow } from '@use-gpu/traits/live';
import { adjustSchema, schemaToAttributes, toCPUDims, getTensorLength, getUniformDims } from '@use-gpu/core';
import { yeet, memo, useMemo, useOne, useRef } from '@use-gpu/live';
import { useInspectHoverable } from '@use-gpu/frame';
import { useMatrixContext, useRenderContext, useViewContext } from '@use-gpu/2d-canvas';

import { LayerReconciler } from '../reconcilers';
import { POINT_SCHEMA } from '../schemas';
import { PointTraits } from '../traits';
import { getScaling, highlightStroke } from '../util/shape';

import { vec2, mat3 } from 'gl-matrix';

const {quote} = LayerReconciler;
const {PI, hypot} = Math;

const useTraits = makeUseTrait(PointTraits);

export type PointProps = TraitProps<typeof PointTraits>;

export const Point: LiveComponent<PointProps> = memo((props: PointProps) => {
  const parsed = useTraits(props);
  const {
      position,
      positions,
      color,
      colors,
      size,
      sizes,

      depth,
      zIndex,

      id,
      ids,
      lookup,
      lookups,

      formats,
      tensor,
  } = parsed;

  const hovered = useInspectHoverable();

  const {attributes, dims, count} = useMemo(() => {
    const schema = adjustSchema(POINT_SCHEMA, formats);
    const attributes = schemaToAttributes(schema, parsed as any);

    const dims = toCPUDims(getUniformDims(schema.positions.format));
    const count = tensor ? getTensorLength(tensor) : positions ? (attributes.positions?.length / dims) || 0 : 1;

    return {attributes, dims, count};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed, position, positions, color, colors, size, sizes, id, ids, lookup, lookups, formats, tensor]);

  // eslint-disable-next-line no-debugger
  if (Number.isNaN(count)) debugger;
  if (!count || !(position || positions)) return;

  // Transform
  const matrix = useMatrixContext();
  const inv = useOne(() => {
    if (!matrix) return matrix;
    return mat3.invert(mat3.create(), matrix);
  }, matrix);

  // Draw
  const renderContext = useRenderContext();
  const {uniforms} = useViewContext();
  
  const matrixRef = useRef(matrix);
  const invRef = useRef(inv);
  matrixRef.current = matrix;
  invRef.current = inv;

  return useMemo(() => {
    const m = mat3.create();
    const v = vec2.create();

    return quote(yeet({
      draw: () => {
        const {context, pixelRatio} = renderContext;
        const {projectionViewMatrix: {current: pvm}} = uniforms;

        const {current: matrix} = matrixRef;
        const {position, positions, size, sizes, color, colors} = attributes;

        if (matrix) {
          mat3.multiply(m, pvm, matrix);
        }
        else {
          mat3.copy(m, pvm);
        }

        const scale = depth ? getScaling(pvm) : pixelRatio;

        let o1 = 0; // Data-point iterator
        let ob = 0; // Channel iterator

        for (let i = 0; i < count; ++i) {
          v[0] = position ? position[0] : positions[ob];
          v[1] = position ? position[1] : positions[ob + 1];

          const s = (sizes ? sizes[o1] : size) / 2 * scale;
          const c = colors ? colors[o1] : color;
          
          vec2.transformMat3(v, v, m);

          context.fillStyle = c;
          context.beginPath();
          context.arc(v[0], v[1], s, 0, PI * 2);
          context.fill();

          if (hovered) {
            highlightStroke(context, pixelRatio);
          }

          o1++;
          ob += dims;
        }
      },
      pick: id || ids ? (xy: XY) => {
        const {pixelRatio} = renderContext;
        const {projectionViewMatrix: {current: pvm}} = uniforms;

        const {position, positions, size, sizes, id, ids, lookup, lookups} = attributes;
        const {current: inv} = invRef;

        const scale = depth ? 1 : getScaling(pvm) / pixelRatio;

        vec2.copy(v, xy as vec2);

        if (inv) {
          vec2.transformMat3(v, v, inv);
        }

        let o1 = 0;
        let ob = 0;

        for (let i = 0; i < count; ++i) {
          const x = position ? position[0] : positions[ob];
          const y = position ? position[1] : positions[ob + 1];

          const s2 = (sizes ? sizes[o1] : size) / 2;
          const d = hypot(x - v[0], y - v[1]);

          if (d < s2 / scale) {
            return [ids ? ids[o1] : id, lookups ? lookups[o1] : (lookup ?? o1)];
          }

          o1++;
          ob += dims;
        }
      } : undefined,
      zIndex,
    }));
  }, [renderContext, uniforms, attributes, id, ids, count, dims, depth, zIndex, hovered]);
}, shouldEqual({
  position: sameShallow(),
  color: sameShallow(),
}), 'Point');
