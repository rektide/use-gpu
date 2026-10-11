import type { LiveComponent } from '@use-gpu/live';
import type { TraitProps } from '@use-gpu/traits/live';
import type { XY } from '@use-gpu/core';

import { makeUseTrait, shouldEqual, sameShallow } from '@use-gpu/traits/live';
import { adjustSchema, schemaToAttributes, toCPUDims, getTensorLength, getUniformDims } from '@use-gpu/core';
import { yeet, memo, useOne } from '@use-gpu/live';
import { useInspectHoverable } from '@use-gpu/frame';
import { useMatrixContext, useRenderContext, useViewContext } from '@use-gpu/2d-canvas';

import { LayerReconciler } from '../reconcilers';
import { POINT_SCHEMA } from '../schemas';
import { PointTraits } from '../traits';
import { getScaling } from '../util/pick';

import { vec2, mat3 } from 'gl-matrix';

const {quote} = LayerReconciler;

const useTraits = makeUseTrait(PointTraits);

export type PointProps = TraitProps<typeof PointTraits>;

export const Point: LiveComponent<PointProps> = (props) => {
  const parsed = useTraits(props);
  const {
      position,
      positions,
      color,
      colors,
      size,
      sizes,

      zIndex,

      id,
      ids,
      lookup,
      lookups,

      formats,
      tensor,
  } = parsed;

  const hovered = useInspectHoverable();

  const schema = useOne(() => adjustSchema(POINT_SCHEMA, formats), formats);
  const attributes = schemaToAttributes(schema, parsed as any);

  const dims = toCPUDims(getUniformDims(schema.positions.format));
  const count = tensor ? getTensorLength(tensor) : positions ? (attributes.positions?.length / dims) || 0 : 1;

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

  const m = mat3.create();
  const v = vec2.create();

  return quote(yeet({
    draw: () => {
      const {context, pixelRatio} = renderContext;
      const {projectionViewMatrix: {current: pvm}} = uniforms;

      if (matrix) {
        mat3.multiply(m, pvm, matrix);
      }
      else {
        mat3.copy(m, pvm);
      }

      let o1 = 0;
      let ob = 0;

      for (let i = 0; i < count; ++i) {
        v[0] = (position ?? positions)[ob];
        v[1] = (position ?? positions)[ob + 1];

        const s = (sizes ? sizes[o1] : size) * pixelRatio;
        const c = colors ? colors[o1] : color;

        vec2.transformMat3(v, v, m);

        context.fillStyle = c;
        context.beginPath();
        context.arc(v[0], v[1], s, 0, Math.PI * 2);
        context.fill();

        if (hovered) {
          context.lineWidth = 7 * pixelRatio;
          context.strokeStyle = '#000000';
          context.stroke();

          context.lineWidth = 4 * pixelRatio;
          context.strokeStyle = '#ffffff';
          context.stroke();
        }

        o1++;
        ob += dims;
      }
    },
    pick: id || ids ? (xy: XY) => {
      const {context, pixelRatio} = renderContext;
      const {projectionViewMatrix: {current: pvm}} = uniforms;

      const scale = getScaling(pvm);

      vec2.copy(v, xy as vec2);

      if (inv) {
        vec2.transformMat3(v, v, inv);
      }

      let o1 = 0;
      let ob = 0;

      for (let i = 0; i < count; ++i) {
        const x = positions[ob];
        const y = positions[ob + 1];

        const s = (sizes ? sizes[o1] : size) * pixelRatio;
        const d = Math.hypot(x - v[0], y - v[1]);

        if (s / scale > d) {
          return [ids ? ids[o1] : id, lookups ? lookups[o1] : (lookup ?? o1)];
        }

        o1++;
        ob += dims;
      }
    } : undefined,
    zIndex,
  }));
};
