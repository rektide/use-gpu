import type { LiveComponent } from '@use-gpu/live';
import type { TraitProps } from '@use-gpu/traits/live';
import type { XY } from '@use-gpu/core';

import { makeUseTrait, shouldEqual, sameShallow } from '@use-gpu/traits/live';
import { adjustSchema, schemaToAttributes, toCPUDims, getUniformDims } from '@use-gpu/core';
import { yeet, memo, useMemo, useOne, useRef } from '@use-gpu/live';
import { useInspectHoverable } from '@use-gpu/frame';
import { useMatrixContext, useRenderContext, useViewContext } from '@use-gpu/2d-canvas';

import { LayerReconciler } from '../reconcilers';
import { ARROW_SCHEMA } from '../schemas';
import { ArrowTraits } from '../traits';
import { getScaling, highlightStroke } from '../util/shape';

import { vec2, mat3 } from 'gl-matrix';

const ARROW_ASPECT = 1.25;

const {quote} = LayerReconciler;

const useTraits = makeUseTrait(ArrowTraits);

export type ArrowProps = TraitProps<typeof ArrowTraits>;

export const Arrow: LiveComponent<ArrowProps> = memo((props) => {
  const parsed = useTraits(props);
  const {
      positions,
      color,
      colors,
      size,
      sizes,
      width,
      widths,
      depth,
      depths,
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
      start,
      end,
      starts,
      ends,

      schema: _,
      formats,
      tensor,
  } = parsed;

  const hovered = useInspectHoverable();

  const {schema, attributes, dims} = useMemo(() => {
    const schema = adjustSchema(ARROW_SCHEMA, formats);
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

    const v1 = vec2.create();
    const v2 = vec2.create();
    const v3 = vec2.create();
    const v4 = vec2.create();
    const v5 = vec2.create();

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
          const s = (sizes ? sizes[o1] : size) * w;
          const c = colors ? colors[o1] : Array.isArray(color) ? color[og] : color;

          const l = loops ? loops[og] : loop;
          const zs = starts ? starts[og] : start;
          const ze = ends ? ends[og] : end;

          context.lineWidth = w;
          context.strokeStyle = c;
          context.beginPath();

          for (let i = 0; i < count; ++i) {
            v1[0] = positions[ob];
            v1[1] = positions[ob + 1];

            vec2.transformMat3(v1, v1, m);

            // Start arrow + begin of line
            if (i === 0 && zs) {
              v2[0] = positions[ob + 2];
              v2[1] = positions[ob + 3];

              vec2.transformMat3(v2, v2, m);
              vec2.sub(v3, v1, v2);

              const l = vec2.length(v3);
              if (l && s) {
                vec2.lerp(v4, v1, v2, ARROW_ASPECT * s / l);
              }

              if (l && size) {
                vec2.normalize(v3, v3);
                [v3[0], v3[1]] = [v3[1], -v3[0]];
                vec2.scale(v3, v3, s / 2);

                context.fillStyle = c;

                context.beginPath();
                context.moveTo(v1[0], v1[1]);
                vec2.scaleAndAdd(v5, v4, v3, 1);
                context.lineTo(v5[0], v5[1]);
                vec2.scaleAndAdd(v5, v4, v3, -1);
                context.lineTo(v5[0], v5[1]);
                context.closePath();
                
                context.fill();
              }

              if (hovered) {
                highlightStroke(context, pixelRatio);
              }
              
              context.beginPath();
              if (l && s) {
                context.moveTo(v4[0], v4[1]);
              }
              else {
                context.moveTo(v1[0], v1[1]);
              }
            }
            // End arrow + end of line
            else if (i === count - 1 && ze) {
              v2[0] = positions[ob - 2];
              v2[1] = positions[ob - 1];

              vec2.transformMat3(v2, v2, m);
              vec2.sub(v3, v1, v2);

              // Finish line with truncation
              const l = vec2.length(v3);
              if (l && s) {
                vec2.lerp(v4, v1, v2, ARROW_ASPECT * s / l);
                context.lineTo(v4[0], v4[1]);
              }
              else {
                context.lineTo(v1[0], v1[1]);
              }

              context.stroke();
              if (hovered) {
                highlightStroke(context, pixelRatio);
              }

              // Add arrow
              if (l && size) {
                vec2.normalize(v3, v3);
                [v3[0], v3[1]] = [v3[1], -v3[0]];
                vec2.scale(v3, v3, s / 2);

                context.fillStyle = c;

                context.beginPath();
                context.moveTo(v1[0], v1[1]);
                vec2.scaleAndAdd(v5, v4, v3, 1);
                context.lineTo(v5[0], v5[1]);
                vec2.scaleAndAdd(v5, v4, v3, -1);
                context.lineTo(v5[0], v5[1]);
                context.closePath();

                context.fill();
              }
            }
            // End of line without arrow
            else if (i === count - 1 && !ze) {
              context.lineTo(v1[0], v1[1]);
              context.stroke();
            }
            // Middle of line
            else if (i) context.lineTo(v1[0], v1[1]);
            // Begin of line
            else context.moveTo(v1[0], v1[1]);

            o1++;
            ob += dims;
          }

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
}, shouldEqual({
  color: sameShallow(),
}), 'Arrow');
