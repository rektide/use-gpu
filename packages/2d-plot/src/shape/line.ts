import type { LiveComponent } from '@use-gpu/live';
import type { TraitProps } from '@use-gpu/traits/live';
import type { XY } from '@use-gpu/core';

import { makeUseTrait, shouldEqual, sameShallow } from '@use-gpu/traits/live';
import { adjustSchema, schemaToAttributes, toCPUDims, getUniformDims } from '@use-gpu/core';
import { yeet, memo, useOne } from '@use-gpu/live';
import { useInspectHoverable } from '@use-gpu/frame';
import { useMatrixContext, useRenderContext, useViewContext } from '@use-gpu/2d-canvas';

import { LayerReconciler } from '../reconcilers';
import { LINE_SCHEMA } from '../schemas';
import { LineTraits } from '../traits';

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
      depths,
      zIndex,

      // TODO: line picking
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

  const schema = useOne(() => adjustSchema(LINE_SCHEMA, formats), formats);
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

      if (dash) context.setLineDash([...dash]);

      for (const count of chunks) {
        const w = (widths ? widths[o1] : width) * pixelRatio;
        const c = colors ? colors[o1] : color;

        context.lineWidth = w;
        context.strokeStyle = c;
        context.beginPath();

        for (let i = 0; i < count; ++i) {
          v[0] = positions[ob];
          v[1] = positions[ob + 1];

          const c = colors ? colors[o1] : color;

          vec2.transformMat3(v, v, m);

          if (i) context.lineTo(v[0], v[1]);
          else context.moveTo(v[0], v[1]);

          o1++;
          ob += dims;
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
      }

      if (dash) context.setLineDash([]);
    },
    zIndex,
  }));
};

export const Line = memo(InnerLine, shouldEqual({
  color: sameShallow(),
}), 'Line');
