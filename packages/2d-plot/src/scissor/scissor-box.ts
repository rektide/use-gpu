import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { ColorLike, XY } from '@use-gpu/core';
import type { Renderable } from '../types';

import { seq } from '@use-gpu/math';
import { gather, yeet, unquote, useOne } from '@use-gpu/live';
import { parseColor } from '@use-gpu/parse';
import { optional, useProp } from '@use-gpu/traits/live';
import { useInspectHoverable, useRangeContext, useNoRangeContext } from '@use-gpu/frame';
import { useCombinedMatrix, useRenderContext, useViewContext } from '@use-gpu/2d-canvas';

import { LayerReconciler } from '../reconcilers';
import { toCSSColor } from '../traits';

import { vec2, mat3 } from 'gl-matrix';

const {reconcile, quote} = LayerReconciler;

export type ScissorBoxProps = PropsWithChildren<{
  matrix?: mat3,
  range?: [number, number][],

  color?: ColorLike,
  width?: number,
  zIndex?: number,
}>;

const parseColorProp = optional(parseColor);

export const ScissorBox: LC<ScissorBoxProps> = (props: ScissorBoxProps) => {
  const {matrix, color, width, zIndex, children} = props;

  const c = toCSSColor(useProp(color, parseColorProp));
  const combined = useCombinedMatrix(matrix);

  const range = props.range ? (useNoRangeContext(), props.range) : useRangeContext();

  const min = useOne(() => seq(2).map(i => range[i]?.[0] ?? -1), range);
  const max = useOne(() => seq(2).map(i => range[i]?.[1] ?? 1), range);

  // Draw
  const renderContext = useRenderContext();
  const {uniforms} = useViewContext();

  const m = mat3.create();
  const ul = vec2.create();
  const ur = vec2.create();
  const bl = vec2.create();
  const br = vec2.create();

  const hovered = useInspectHoverable();

  return (
    reconcile(
      quote(
        gather(
          unquote(children),
          (draws: Renderable[]) => {
            const picks = useOne(() => {
              draws.sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));
              return draws.slice().reverse().filter(draw => !!draw.pick);
            }, draws);

            const draw = () => {
              for (const {draw} of draws) {
                draw?.();
              }
            };

            return quote(yeet({
              draw: () => {
                const {context, pixelRatio} = renderContext;
                const {projectionViewMatrix: {current: pvm}} = uniforms;

                if (combined) {
                  mat3.multiply(m, pvm, combined);
                }
                else {
                  mat3.copy(m, pvm);
                }

                ul[0] = min[0];
                ul[1] = min[1];
                br[0] = max[0];
                br[1] = max[1];
                ur[0] = max[0];
                ur[1] = min[1];
                bl[0] = min[0];
                bl[1] = max[1];

                vec2.transformMat3(ul, ul, m);
                vec2.transformMat3(ur, ur, m);
                vec2.transformMat3(bl, bl, m);
                vec2.transformMat3(br, br, m);

                context.save();
                traceBox(context, ul, ur, bl, br);
                context.clip();

                draw();

                context.restore();

                if (c && width) {
                  traceBox(context, ul, ur, bl, br);

                  context.lineWidth = width;
                  context.strokeStyle = c;
                  context.stroke();
                }
                
                if (hovered) {
                  traceBox(context, ul, ur, bl, br);

                  context.lineWidth = 7 * pixelRatio;
                  context.strokeStyle = '#000000';
                  context.stroke();

                  context.lineWidth = 4 * pixelRatio;
                  context.strokeStyle = '#ffffff';
                  context.stroke();
                }
              },
              pick: picks.length ? (xy: XY) => {
                const [x, y] = xy;
                if (x >= min[0] && x <= max[0] && y >= min[1] && y <= max[1]) {
                  for (const {pick} of picks) if (pick) {
                    const res = pick(xy);
                    if (res != null) return res;
                  }
                }
              } : undefined,
              zIndex,
            }));
          }
        )
      )
    )
  );
};

const traceBox = (context: CanvasRenderingContext2D, ul: vec2, ur: vec2, bl: vec2, br: vec2) => {
  context.beginPath();
  context.moveTo(ul[0], ul[1]);
  context.lineTo(ur[0], ur[1]);
  context.lineTo(br[0], br[1]);
  context.lineTo(bl[0], bl[1]);
  context.closePath();
};
