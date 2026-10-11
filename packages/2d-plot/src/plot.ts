import type { LiveComponent, PropsWithChildren } from '@use-gpu/live';
import type { Renderable } from './types/canvas';

import { use, wrap, gather, yeet, unquote, useOne } from '@use-gpu/live';
import { QueueReconciler, useCanvasEvents } from '@use-gpu/frame';
import { useViewContext } from '@use-gpu/2d-canvas';

import { LayerReconciler } from './reconcilers';

const { quote: quoteQ } = QueueReconciler;
const { reconcile, quote } = LayerReconciler;

export type PlotProps = PropsWithChildren<object>;

const OPTIONS = {};

export const Plot: LiveComponent<PlotProps> = (props) => {
  const {children} = props;

  const {pick} = useViewContext();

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
                draw();
              }
            };

            const handlers = useCanvasEvents(null, {
              pointerPick: (e: PointerEvent) => {
                const xy = pick(e);
                for (const {pick} of picks) if (pick) {
                  const res = pick(xy);
                  if (res != null) return res;
                }
              },
            });

            return [
              handlers,
              quoteQ(yeet(draw)),
            ];
          },
        )
      )
    )
  );
};
