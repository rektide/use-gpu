/* eslint-disable @typescript-eslint/no-unused-vars */
import type { LiveComponent } from '@use-gpu/live';
import type { XY } from '@use-gpu/math';
import type { VectorLike } from '@use-gpu/core';
import type { TraitProps } from '@use-gpu/traits';

import { yeet, memo, useMemo, useOne, useRef } from '@use-gpu/live';
import { makeUseTrait, shouldEqual, sameShallow } from '@use-gpu/traits/live';
import { adjustSchema, schemaToAttributes, toCPUDims, getTensorLength, getUniformDims } from '@use-gpu/core';
import { useInspectHoverable } from '@use-gpu/frame';
import { useMatrixContext, useRenderContext, useViewContext } from '@use-gpu/2d-canvas';

import { LayerReconciler } from '../reconcilers';
import { LABEL_SCHEMA } from '../schemas';
import { LabelTraits } from '../traits';
import { getScaling } from '../util/shape';
import { formatNumber } from '../util/format';

import { vec2, mat3 } from 'gl-matrix';

const {quote} = LayerReconciler;

const useTraits = makeUseTrait(LabelTraits);

export type LabelProps = TraitProps<typeof LabelTraits>;

const toArrayMap = <T>(xs: VectorLike, map: (x: number) => T) => {
  const out = [];
  for (const x of xs) out.push(map(x));
  return out;
};

export const Label: LiveComponent<LabelProps> = memo((props) => {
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

    label,
    labels,
    precision = 3,
    formatter,
    values,

    id,
    ids,
    lookup,
    lookups,

    tensor,
    formats,

    placement,
    offset,

    expand = 0,
    family = 'sans-serif',
    weight = 'normal',
    style = 'normal'
  } = parsed;

  // Resolve label strings
  const resolvedFormatter = useMemo(() => formatter ?? ((x: number) => formatNumber(x, precision)), [formatter, precision]);
  const resolvedLabels = (label ?? labels) != null ? (
    useMemo(() => labels ?? [label], [labels, label])
  ) : (
    useMemo(() => values ? toArrayMap(values, resolvedFormatter) : [], [values, resolvedFormatter])
  );

  const hovered = useInspectHoverable();

  const {schema, attributes, dims, count} = useMemo(() => {
    const schema = adjustSchema(LABEL_SCHEMA, formats);
    const attributes = schemaToAttributes(schema, parsed as any);

    const dims = toCPUDims(getUniformDims(schema.positions.format));
    const count = tensor ? getTensorLength(tensor) : positions ? (attributes.positions?.length / dims) || 0 : 1;

    return {schema, attributes, dims, count};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed, position, positions, color, colors, size, sizes, id, ids, lookup, lookups, formats, tensor]);

  if (!count || !(position || positions)) return;

  // Transform
  const matrix = useMatrixContext();

  // Draw
  const renderContext = useRenderContext();
  const {uniforms} = useViewContext();

  const matrixRef = useRef(matrix);
  matrixRef.current = matrix;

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

        let o1 = 0;
        let ob = 0;

        context.textAlign = placement[0] < 0 ? 'right' : placement[0] > 0 ? 'left' : 'center';
        context.textBaseline = placement[0] < 0 ? 'top' : placement[0] > 0 ? 'bottom' : 'middle';

        for (let i = 0; i < count; ++i) {
          v[0] = (position ?? positions)[ob];
          v[1] = (position ?? positions)[ob + 1];

          const s = (sizes ? sizes[o1] : size) * pixelRatio * scale;
          const c = colors ? colors[o1] : color;
          const t = resolvedLabels[o1];

          vec2.transformMat3(v, v, m);

          v[0] += offset[0];
          v[1] += offset[1];

          context.font = `${style} ${weight} ${s}px ${family}`;
          context.fillStyle = c;

          if (expand) {
            context.lineWidth = expand * pixelRatio;
            context.strokeStyle = c;
            context.strokeText(t, v[0], v[1]);
          }
          context.fillText(t, v[0], v[1]);

          if (hovered) {
            context.lineWidth = 7 * pixelRatio;
            context.strokeStyle = '#000000';
            context.strokeText(t, v[0], v[1]);

            context.lineWidth = 4 * pixelRatio;
            context.strokeStyle = '#ffffff';
            context.strokeText(t, v[0], v[1]);
          }

          o1++;
          ob += dims;
        }
      },
      pick: id || ids ? (xy: XY) => {
        const {context, pixelRatio} = renderContext;
        const {projectionViewMatrix: {current: pvm}} = uniforms;

        const {current: matrix} = matrixRef;
        const {position, positions, size, sizes, id, ids, lookup, lookups} = attributes;

        if (matrix) {
          mat3.copy(m, matrix);
        }
        else {
          mat3.identity(m);
        }

        const [x, y] = xy;

        const scale = depth ? 1 : getScaling(pvm) / pixelRatio;

        let o1 = 0;
        let ob = 0;

        context.textAlign = placement[0] < 0 ? 'right' : placement[0] > 0 ? 'left' : 'center';
        context.textBaseline = placement[0] < 0 ? 'top' : placement[0] > 0 ? 'bottom' : 'middle';

        for (let i = 0; i < count; ++i) {
          v[0] = (position ?? positions)[ob];
          v[1] = (position ?? positions)[ob + 1];

          const s = sizes ? sizes[o1] : size;
          const t = resolvedLabels[o1];

          vec2.transformMat3(v, v, m);

          v[0] += offset[0];
          v[1] += offset[1];

          context.font = `${style} ${weight} ${s}px ${family}`;

          const {
            actualBoundingBoxLeft,
            actualBoundingBoxRight,
            fontBoundingBoxAscent,
            fontBoundingBoxDescent,
          } = context.measureText(t);

          const dx = (v[0] - x) * scale;
          const dy = (v[1] - y) * scale;

          if (
            dx >= -actualBoundingBoxLeft &&
            dx <= actualBoundingBoxRight &&
            dy >= -fontBoundingBoxAscent &&
            dy <= fontBoundingBoxDescent
          ) {
            return [ids ? ids[o1] : id, lookups ? lookups[o1] : (lookup ?? o1)];
          }

          o1++;
          ob += dims;
        }
      } : undefined,
      zIndex,
    }));
  }, [renderContext, uniforms, attributes, resolvedLabels, family, offset, style, weight, id, ids, count, dims, depth, zIndex, placement, expand, hovered]);
}, shouldEqual({
  position: sameShallow(),
  color: sameShallow(),
}), 'Label');
