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
import { getScaling, highlightStroke, distanceToLine, projectOnLineRelative } from '../util/shape';

import { vec2, mat3 } from 'gl-matrix';

const ARROW_ASPECT = 1.25;

const {quote} = LayerReconciler;
const {abs} = Math;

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
      zIndex,

      id,
      ids,
      lookup,
      lookups,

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

      formats,
      tensor,
  } = parsed;

  const hovered = useInspectHoverable();

  const {attributes, dims} = useMemo(() => {
    const schema = adjustSchema(ARROW_SCHEMA, formats);
    const attributes = schemaToAttributes(schema, parsed as any);

    const dims = toCPUDims(getUniformDims(schema.positions.format));

    return {attributes, dims};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed, positions, color, colors, size, sizes, width, widths, id, ids, lookup, lookups, formats, tensor]);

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
        const {positions, size, sizes, width, widths, color, colors} = attributes;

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

        context.lineJoin = join === 'tangent' ? 'miter' : join ?? 'bevel';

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

          for (let i = 0; i < count + +!!l; ++i) {
            const wrap = (i === count ? count * dims : 0);
            v1[0] = positions[ob - wrap];
            v1[1] = positions[ob + 1 - wrap];

            vec2.transformMat3(v1, v1, m);

            // Start arrow + begin of line
            if (i === 0 && zs) {
              v2[0] = positions[ob + dims];
              v2[1] = positions[ob + dims + 1];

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
              v2[0] = positions[ob - dims];
              v2[1] = positions[ob - dims + 1];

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
      pick: id || ids ? (xy: XY) => {
        const {pixelRatio} = renderContext;
        const {projectionViewMatrix: {current: pvm}} = uniforms;

        const {positions, width, widths, id, ids, lookup, lookups} = attributes;
        const {current: inv} = invRef;

        const scale = depth ? 1 : getScaling(pvm) / pixelRatio;

        vec2.copy(v, xy as vec2);

        if (inv) {
          vec2.transformMat3(v, v, inv);
        }

        const [x, y] = v;

        let o1 = 0; // Data-point iterator
        let ob = 0; // Channel iterator
        let oc = 0; // Chunk iterator
        let og = 0; // Group iterator

        for (const count of chunks) {
          const w2 = (widths ? widths[o1] : width) / 2;
          const l = loops ? loops[og] : loop;

          v2[0] = positions[ob];
          v2[1] = positions[ob + 1];

          for (let i = 1; i < count + +!!l; ++i) {
            const wrap = (i === count ? count * dims : 0);
            v1[0] = positions[ob + dims - wrap];
            v1[1] = positions[ob + dims + 1 - wrap];

            const d = abs(distanceToLine(x, y, v1[0], v1[1], v2[0], v2[1]));

            if (d < w2 / scale) {
              const f = projectOnLineRelative(x, y, v1[0], v1[1], v2[0], v2[1]);
              if (f >= 0 && f <= 1) {
                return [ids ? ids[o1] : id, lookups ? lookups[o1] : (lookup ?? o1)];
              }
            }

            vec2.copy(v2, v1);

            o1++;
            ob += dims;
          }
          
          if (!l) {
            o1++;
            ob += dims;
          }

          oc++;
          if (!groups || groups[og] === oc) {
            oc = 0;
            og++;
          }
        }
      } : undefined,
      zIndex,
    }));
  }, [renderContext, uniforms, attributes, chunks, groups, dims, dash, join, start, starts, end, ends, id, ids, loop, loops, depth, zIndex, hovered]);
}, shouldEqual({
  color: sameShallow(),
}), 'Arrow');
