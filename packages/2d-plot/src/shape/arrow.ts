import type { LiveComponent } from '@use-gpu/live';
import type { TraitProps } from '@use-gpu/traits/live';
import type { XY } from '@use-gpu/core';

import { makeUseTrait, shouldEqual, sameShallow } from '@use-gpu/traits/live';
import { adjustSchema, schemaToAttributes, toCPUDims, getUniformDims } from '@use-gpu/core';
import { yeet, memo, useOne } from '@use-gpu/live';
import { useInspectHoverable } from '@use-gpu/frame';
import { useMatrixContext, useRenderContext, useViewContext } from '@use-gpu/2d-canvas';

import { LayerReconciler } from '../reconcilers';
import { ARROW_SCHEMA } from '../schemas';
import { ArrowTraits } from '../traits';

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

      // TODO: arrow picking
      //id,
      //ids,
      //lookup,
      //lookups,

      count,
      chunks,
      groups,
      loop,
      loops,

      dash,

      schema: _,
      formats,
      tensor,
  } = parsed;

  const hovered = useInspectHoverable();

  const schema = useOne(() => adjustSchema(ARROW_SCHEMA, formats), formats);
  const attributes = schemaToAttributes(schema, parsed as any);

  const dims = toCPUDims(getUniformDims(schema.positions.format));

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

      if (matrix) {
        mat3.multiply(m, pvm, matrix);
      }
      else {
        mat3.copy(m, pvm);
      }

      let o1 = 0;
      let ob = 0;

      if (dash) context.setLineDash([...dash]);

      for (const count of chunks) {
        const w = (widths ? widths[o1] : width) * pixelRatio;
        const s = (sizes ? sizes[o1] : size) * w;
        const c = colors ? colors[o1] : color;

        context.lineWidth = w;
        context.strokeStyle = c;
        context.beginPath();

        for (let i = 0; i < count; ++i) {
          v1[0] = positions[ob];
          v1[1] = positions[ob + 1];

          const c = colors ? colors[o1] : color;

          vec2.transformMat3(v1, v1, m);

          if (i === count - 1) {
            v2[0] = positions[ob - 2];
            v2[1] = positions[ob - 1];

            vec2.transformMat3(v2, v2, m);
            vec2.sub(v3, v1, v2);

            const l = vec2.length(v3);
            if (l && s) {
              vec2.lerp(v4, v1, v2, ARROW_ASPECT * s / l);
              context.lineTo(v4[0], v4[1]);
            }

            context.stroke();

            if (hovered) {
              context.lineWidth = 7 * pixelRatio;
              context.strokeStyle = '#000000';
              context.stroke();

              context.lineWidth = 4 * pixelRatio;
              context.strokeStyle = '#ffffff';
              context.stroke();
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
              context.fill();
            }
          }
          else if (i) context.lineTo(v1[0], v1[1]);
          else context.moveTo(v1[0], v1[1]);

          o1++;
          ob += dims;
        }

        if (hovered) {
          context.lineWidth = 7 * pixelRatio;
          context.strokeStyle = '#000000';
          context.stroke();

          context.lineWidth = 4 * pixelRatio;
          context.strokeStyle = '#ffffff';
          context.stroke();
        }
      }

      if (dash) context.setLineDash([]);
    },
    zIndex,
  }));
}, shouldEqual({
  color: sameShallow(),
}), 'Arrow');
