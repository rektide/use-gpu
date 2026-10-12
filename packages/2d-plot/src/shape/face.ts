/* eslint-disable @typescript-eslint/no-unused-vars */
import type { LiveComponent } from '@use-gpu/live';
import type { TraitProps } from '@use-gpu/traits';

import { makeUseTrait, shouldEqual, sameShallow } from '@use-gpu/traits/live';
import { adjustSchema, schemaToAttributes, toCPUDims, getUniformDims } from '@use-gpu/core';
import { yeet, memo, useMemo, useOne, useRef } from '@use-gpu/live';
import { useInspectHoverable } from '@use-gpu/frame';
import { useMatrixContext, useRenderContext, useViewContext } from '@use-gpu/2d-canvas';

import { LayerReconciler } from '../reconcilers';
import { FACE_SCHEMA } from '../schemas';
import { FaceTraits } from '../traits';
import { highlightStroke } from '../util/shape';

import { mat3, vec2 } from 'gl-matrix';

const {quote} = LayerReconciler;

const useTraits = makeUseTrait(FaceTraits);

export type FaceProps = TraitProps<typeof FaceTraits>;

export const InnerFace: LiveComponent<FaceProps> = (props) => {

  const parsed = useTraits(props);
  const {
      positions,
      color,
      colors,
      zIndex,

      id,
      ids,

      count,
      indexed,
      chunks,
      groups,
      concave,

      schema: _,
      formats,
      tensor,

      ...flags
  } = parsed;

  const hovered = useInspectHoverable();

  const {schema, attributes, dims} = useMemo(() => {
    const schema = adjustSchema(FACE_SCHEMA, formats);
    const attributes = schemaToAttributes(schema, parsed as any);

    const dims = toCPUDims(getUniformDims(schema.positions.format));

    return {schema, attributes, dims};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed, positions, color, colors, id, ids, formats, tensor]);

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

        let o1 = 0; // Data-point iterator
        let ob = 0; // Channel iterator
        let oc = 0; // Chunk iterator
        let og = 0; // Group iterator

        for (const count of chunks) {
          const c = colors ? colors[o1] : Array.isArray(color) ? color[og] : color;

          context.fillStyle = c;
          if (oc === 0) context.beginPath();

          for (let i = 0; i < count; ++i) {
            v[0] = positions[ob];
            v[1] = positions[ob + 1];

            vec2.transformMat3(v, v, m);

            if (i) context.lineTo(v[0], v[1]);
            else context.moveTo(v[0], v[1]);

            o1++;
            ob += dims;
          }

          context.closePath();

          oc++;
          if (!groups || groups[og] === oc) {
            context.fill();

            if (hovered) {
              highlightStroke(context, pixelRatio);
            }

            oc = 0;
            og++;
          }
        }
      },
      pick: id || ids ? (xy: XY) => {
        const {context, pixelRatio} = renderContext;
        const {projectionViewMatrix: {current: pvm}} = uniforms;

        const {position, positions, width, widths, id, ids} = attributes;
        const {current: inv} = invRef;

        vec2.copy(v, xy as vec2);

        if (inv) {
          vec2.transformMat3(v, v, inv);
        }

        const [x, y] = v;

        let o1 = 0; // Data-point iterator
        let ob = 0; // Channel iterator
        let oc = 0; // Chunk iterator
        let og = 0; // Group iterator

        let inside = false;
        let oref = o1;

        for (const count of chunks) {
          v2[0] = positions[ob];
          v2[1] = positions[ob + 1];

          let winding = 0;

          // Determine winding for ring
          for (let i = 1; i < count + 1; ++i) {
            const wrap = (i === count ? count * dims : 0);
            v1[0] = positions[ob + dims - wrap];
            v1[1] = positions[ob + dims + 1 - wrap];

            const ax = v2[0] - v1[0];
            const ay = v2[1] - v1[1];

            const bx = x - v1[0];
            const by = y - v1[1];

            const s = ax * by - ay * bx;
            if (v1[1] <= y) {
              if (v2[1] > y) if (s > 0) winding++;
            }
            else {
              if (v2[1] <= y) if (s < 0) winding--;
            }

            vec2.copy(v2, v1);

            o1++;
            ob += dims;
          }

          // First ring is outer boundary, other rings are holes
          if (winding) inside = !oc;

          oc++;
          if (!groups || groups[og] === oc) {
            if (inside) {
              return [ids ? ids[oref] : id, 0];
            }

            oref = o1;

            oc = 0;
            og++;
          }
        }
      } : undefined,
      zIndex,
    }));
  }, [renderContext, uniforms, attributes, id, ids, chunks, groups, dims, zIndex, hovered]);
};

export const Face = memo(InnerFace, shouldEqual({
  color: sameShallow(),
}), 'Face');

