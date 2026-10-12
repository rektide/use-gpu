import type { LiveComponent } from '@use-gpu/live';
import type { TraitProps } from '@use-gpu/traits/live';
import type { XY } from '@use-gpu/core';

import { makeUseTrait, shouldEqual, sameShallow } from '@use-gpu/traits/live';
import { adjustSchema, schemaToAttributes, toCPUDims, getUniformDims } from '@use-gpu/core';
import { yeet, memo, useMemo, useOne, useRef } from '@use-gpu/live';
import { useInspectHoverable } from '@use-gpu/frame';
import { useMatrixContext, useRenderContext, useViewContext } from '@use-gpu/2d-canvas';

import { LayerReconciler } from '../reconcilers';
import { LINE_SCHEMA } from '../schemas';
import { LineTraits } from '../traits';
import { getScaling, highlightStroke } from '../util/shape';

import { vec2, mat3 } from 'gl-matrix';

const {quote} = LayerReconciler;

const useTraits = makeUseTrait(LineTraits);

export type LineProps = TraitProps<typeof LineTraits>;

export const InnerLine: LiveComponent<LineProps> = (props) => {
  const parsed = useTraits(props);
  const {
      positions,
      color,
      colors,
      width,
      widths,

      depth,
      zIndex,

      id,
      ids,
      lookup,
      lookups,

      count,
      chunks,
      groups,
      loop,
      loops,
      join,

      dash,

      schema: _,
      formats,
      tensor,
  } = parsed;
  
  const hovered = useInspectHoverable();

  const {schema, attributes, dims} = useMemo(() => {
    const schema = adjustSchema(LINE_SCHEMA, formats);
    const attributes = schemaToAttributes(schema, parsed as any);

    const dims = toCPUDims(getUniformDims(schema.positions.format));

    return {schema, attributes, dims};
  }, [positions, color, colors, width, widths, id, ids, lookup, lookups, formats, tensor]);

  if (!chunks || !positions) return;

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

        const scale = depth ? getScaling(pvm) / pixelRatio : 1;

        let o1 = 0; // Data-point iterator
        let ob = 0; // Channel iterator
        let oc = 0; // Chunk iterator
        let og = 0; // Group iterator

        if (dash) context.setLineDash([...dash]);

        context.lineJoin = join ?? 'bevel';

        for (const count of chunks) {
          const w = (widths ? widths[o1] : width) * pixelRatio * scale;
          const c = colors ? colors[o1] : Array.isArray(color) ? color[og] : color;
          const l = loops ? loops[og] : loop;

          context.lineWidth = w;
          context.strokeStyle = c;
          context.beginPath();

          for (let i = 0; i < count; ++i) {
            v[0] = positions[ob];
            v[1] = positions[ob + 1];

            vec2.transformMat3(v, v, m);

            if (i) context.lineTo(v[0], v[1]);
            else context.moveTo(v[0], v[1]);

            o1++;
            ob += dims;
          }

          if (l) context.closePath();

          context.stroke();

          if (hovered) {
            highlightStroke(context, pixelRatio);
          }

          oc++;
          if (!groups || groups[og] === oc) {
            oc = 0;
            og++;
          }
        }

        if (dash) context.setLineDash([]);
      },
      zIndex,
    }));
  }, [renderContext, uniforms, attributes, chunks, groups, depth, hovered]);
};

export const Line = memo(InnerLine, shouldEqual({
  color: sameShallow(),
}), 'Line');
