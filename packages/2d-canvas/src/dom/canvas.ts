import type { LiveComponent, PropsWithChildren } from '@use-gpu/live';
import type { CanvasRenderContext } from '../types/canvas';

import { provide, use, wrap, yeet, useCallback, useContext, useMemo, useOne, useRef, incrementVersion } from '@use-gpu/live';
import { Queue, QueueReconciler, SyncLoop, LayoutContext, useInspectable } from '@use-gpu/frame';

import { RenderContext } from '../providers/render-provider';

const {quote} = QueueReconciler;

export type CanvasProps = PropsWithChildren<{
  canvas: HTMLCanvasElement,

  backgroundColor?: string,

  width: number,
  height: number,
  pixelRatio?: number,
}>;

export const Canvas: LiveComponent<CanvasProps> = (props: CanvasProps) => {
  const {
    width,
    height,
    pixelRatio = 1,
    canvas,
    children,
    backgroundColor = '#FFFFFF',
  } = props;

  if (width * height === 0) return;

  const layout = useMemo(() => [0, height / pixelRatio, width / pixelRatio, 0], [width, height, pixelRatio]);

  const context = useMemo(
    () => canvas.getContext('2d'),
    [canvas],
  );

  const renderContext = useOne(() => ({
    width,
    height,
    pixelRatio,
    canvas,
    context,
  } as CanvasRenderContext), [
    width,
    height,
    pixelRatio,
    canvas,
    context,
  ]);

  const inspect = useInspectable();
  inspect({
    canvas: {
      element: canvas,
      context,
    },
  });

  return (
    wrap(Queue,
      provide(RenderContext, renderContext,
        provide(LayoutContext, layout,
          // Wrap everything in a paint-flushing loop so that canvas resize is processed in one pass
          use(SyncLoop, {
            children: [
              quote(yeet(() => {
                context.reset();
                context.fillStyle = backgroundColor;
                context.fillRect(0, 0, width, height);
              })),
              children,
            ]
          })
        )
      )
    )
  );
};
