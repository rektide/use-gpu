import type { LiveComponent, LiveElement, PropsWithChildren } from '@use-gpu/live';
import type { ShaderModule } from '@use-gpu/shader';
import type { UniformType, Rectangle, XY, XYZW } from '@use-gpu/core';
import type { WheelEvent } from '@use-gpu/workbench';
import type { FitInto, Direction, OverflowMode, LayoutElement, LayoutBoxPicker, LayoutPickMode, LayoutRenderer } from '../types';

import { useProp } from '@use-gpu/traits/live';
import { memo, use, gather, yeet, extend, useFiberId, useOne, useMemo } from '@use-gpu/live';
import { useForceUpdate, useInspectable } from '@use-gpu/frame';
import { bindBundle, bundleToAttribute, chainTo } from '@use-gpu/shader/wgsl';
import { getSource } from '@use-gpu/workbench';

import { getScrolledPosition } from '@use-gpu/wgsl/layout/scroll.wgsl';
import { getShiftedRectangle } from '@use-gpu/wgsl/layout/shift.wgsl';

import { getBlockMinMax } from '../lib/block';
import { makeBoxPicker, memoFit, memoLayout, isHorizontal } from '../lib/util';
import { parseOverflow } from '../parse';
import { BoxLayout } from '../render';
import { ScrollBar } from '../element/scrollbar';
import { Block } from './block';

const NO_FIXED: [null, null] = [null, null];
const NO_POINT4: XYZW = [0, 0, 0, 0];

const OFFSET_BINDING = bundleToAttribute(getScrolledPosition, 'getOffset');
const CLIP_BINDING = {name: 'getClip', format: 'vec4<f32>' as UniformType};

const SCROLLBAR = use(ScrollBar, {});

export type OverflowProps = PropsWithChildren<{
  x?: OverflowMode,
  y?: OverflowMode,

  scrollX?: number,
  scrollY?: number,

  scrollBar?: LiveElement,

  direction?: Direction,
}>;

export const Overflow: LiveComponent<OverflowProps> = memo((props: OverflowProps) => {
  const {
    scrollX = 0,
    scrollY = 0,
    scrollBar = SCROLLBAR,
    direction = 'y',
    children,
  } = props;

  const [version, forceUpdate] = useForceUpdate();

  const x = useProp(props.x, parseOverflow);
  const y = useProp(props.y, parseOverflow);

  const isX = isHorizontal(direction);

  const hasScrollX = x === 'scroll' || x === 'auto';
  const hasScrollY = y === 'scroll' || y === 'auto';

  const api = useOne(() => {
    // Scroll distance
    const scrollRef = [0, 0] as XY;
    // Inverted scroll distance
    const offsetRef = [0, 0] as XY;
    // Size of scroll area + content (outer w/h, inner w/h)
    const sizeRef = [0, 0, 0, 0] as XYZW;
    // Visible viewport in content coordinates
    const clipRef = [0, 0, 0, 0] as XYZW;
    // Top-left position of outer box
    const boxRef = [0, 0] as XY;

    const scrollTo = (x?: number | null, y?: number | null) => {
      const [outerWidth, outerHeight, innerWidth, innerHeight] = sizeRef;

      if (x != null) {
        const max = Math.max(0, innerWidth - outerWidth);
        const pos = scrollRef[0] = Math.max(0, Math.min(max, x));
        offsetRef[0] = -pos;
        clipRef[0] = pos;
        clipRef[2] = pos + outerWidth;
      }

      if (y != null) {
        const max = Math.max(0, innerHeight - outerHeight);
        const pos = scrollRef[1] = Math.max(0, Math.min(max, y));
        offsetRef[1] = -pos;
        clipRef[1] = pos;
        clipRef[3] = pos + outerHeight;
      }
    };

    let canScrollX = false;
    const wheel = (event: WheelEvent) => {
      // eslint-disable-next-line prefer-const
      let { moveX: dx, moveY: dy } = event;
      if (dx != null && dx !== 0) canScrollX = true;
      if (!hasScrollY && !canScrollX) dx = dy;
      scrollBy(dx, dy);
    };

    const scrollBy = (dx?: number | null, dy?: number | null) => {
      scrollTo(
        dx != null ? scrollRef[0] + dx : null,
        dy != null ? scrollRef[1] + dy : null,
      );
    };

    const shouldScroll = () => {
      const [outerWidth, outerHeight, innerWidth, innerHeight] = sizeRef;
      return [outerWidth < innerWidth, outerHeight < innerHeight];
    };

    const updateScrollRange = (layout: Rectangle, size: XY, scrollBarWidth: number, scrollBarHeight: number) => {
      const before = shouldScroll();
      const [l, t, r, b] = layout;
      boxRef[0] = l;
      boxRef[1] = t;
      sizeRef[0] = r - l;
      sizeRef[1] = b - t;
      sizeRef[2] = size[0];
      sizeRef[3] = size[1];

      const after = shouldScroll();
      sizeRef[0] = r - l - (after[1] ? scrollBarWidth : 0);
      sizeRef[1] = b - t - (after[0] ? scrollBarHeight : 0);

      const [x, y] = scrollRef;
      scrollTo(x, y);

      return (isX && before[0] !== after[0]) || (!isX && before[1] !== after[1]);
    };

    const c = getSource(CLIP_BINDING, clipRef);
    const b = getSource(OFFSET_BINDING, boxRef);
    const o = getSource(OFFSET_BINDING, offsetRef);
    const s = getSource(OFFSET_BINDING, scrollRef);

    const shift = bindBundle(getShiftedRectangle, {getOffset: b});
    const clip = chainTo(c, shift);

    const transform = bindBundle(getScrolledPosition, {getOffset: o});
    const inverse = bindBundle(getScrolledPosition, {getOffset: s});

    return {clip, transform, inverse, sizeRef, scrollRef, shouldScroll, updateScrollRange, scrollTo, scrollBy, wheel};
  });

  const {clip, transform, inverse, sizeRef, scrollRef, shouldScroll, updateScrollRange, scrollTo, scrollBy, wheel} = api;

  useOne(() => scrollTo(scrollX, null), scrollX);
  useOne(() => scrollTo(null, scrollY), scrollY);

  const id = useFiberId();
  const inspect = useInspectable();

  const Resume = (els: LayoutElement[]) => {
    return useMemo(() => {
      const sizing = getBlockMinMax(els, NO_FIXED, [0, 0, 0, 0], direction);
      const [{margin, fit: fitBlock}, ...scrollBars] = els;
      const [ml, mt] = margin;

      const scrollBarWidth  = hasScrollY ? scrollBars[hasScrollX ? 1 : 0].sizing[2] : 0;
      const scrollBarHeight = hasScrollX ? scrollBars[0].sizing[3] : 0;

      const fitInto = (into: FitInto) => {
        const sizes   = [] as XY[];
        const offsets = [] as XY[];
        const renders = [] as (LayoutRenderer[]);
        const pickers = [] as (LayoutBoxPicker | null | undefined)[];

        const fit = () => {
          sizes.length = 0;
          offsets.length = 0;
          renders.length = 0;
          pickers.length = 0;

          const [shouldScrollX, shouldScrollY] = shouldScroll();

          const padX = (shouldScrollY ? scrollBarWidth  : 0);
          const padY = (shouldScrollX ? scrollBarHeight : 0);

          const resolved: FitInto = isX
            ? [null, into[1] != null ? into[1] - padX : null, into[2] - padX, into[3] - padY]
            : [into[0] != null ? into[0] - padX : null, null, into[2] - padX, into[3] - padY];

          const {ids = [], render, pick, size} = fitBlock(resolved);

          sizes.push(size);
          offsets.push([ml, mt]);
          renders.push(render);
          pickers.push(pick);

          for (const {fit} of scrollBars) {
            const {id, render, pick, size} = fit(into);

            ids.push(id);
            sizes.push(size);
            offsets.push([0, 0]);
            renders.push(render);
            pickers.push(pick);
          }

          inspect({
            layout: {
              into,
              size,
              sizes,
              offsets,
            },
          });

          const outer = size.slice() as XY;
          if (shouldScrollY) outer[0] += scrollBarWidth;
          if (shouldScrollX) outer[1] += scrollBarHeight;

          return [ids, outer, size];
        };

        const [ids, outer, size] = fit();

        const elsInside = {
          ids: ids.slice(0, -scrollBars.length),
          sizes: [sizes[0]],
          offsets: [offsets[0]],
          renders: [renders[0]],
          pickers: [pickers[0]],
        };
        
        const elsOutside = {
          ids: ids.slice(-scrollBars.length),
          sizes: sizes.slice(1),
          offsets: offsets.slice(1),
          renders: renders.slice(1),
          pickers: pickers.slice(1),
        };

        const pickInside = makeBoxPicker(
          id, elsInside.ids,
          elsInside.sizes, elsInside.offsets, elsInside.pickers,
          scrollRef, {wheel}, false,
        );

        const pickOutside = makeBoxPicker(
          id, elsOutside.ids,
          elsOutside.sizes, elsOutside.offsets, elsOutside.pickers,
          undefined, {wheel}
        );
        
        return {
          id,
          ids,
          size: outer,
          render: memoLayout((
            box: Rectangle,
            origin: Rectangle,
            z: number,
            parentClip: ShaderModule | null,
            parentMask: ShaderModule | null,
            parentTransform: ShaderModule | null,
          ) => {

            // If scrollbar must appear/disappear, re-fit.
            if (updateScrollRange(box, size as XY, scrollBarWidth, scrollBarHeight) && (hasScrollX || hasScrollY)) {
              const [o, s] = fit();
              updateScrollRange(box, s as XY, scrollBarWidth, scrollBarHeight);
              if (o[0] !== outer[0] || o[1] !== outer[1]) forceUpdate();
            }

            const outside = {
              box,
              origin,
              z,
              clip: parentClip,
              mask: parentMask,
              transform: parentTransform,
            };

            return [
              use(BoxLayout,
                {
                  ...elsInside,
                  clip,
                  transform,
                  inverse,
                },
                outside,
              ),
              use(BoxLayout,
                elsOutside,
                outside,
              ),
            ];
          }),
          pick: (x: number, y: number, l: number, t: number, r: number, b: number, mode: LayoutPickMode) => {
            const w = into[2] || (r - l);
            const h = into[3] || (b - t);
            return pickInside(x, y, l, t, r, b, mode) ?? pickOutside(x, y, l, t, l + w, t + h, mode);
          },
        };
      };

      return yeet({
        sizing,
        margin: NO_POINT4,
        stretch: true,
        fit: memoFit(fitInto),
        prefit: memoFit(fitInto),
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [props, els, version]);
  };

  const scrollBarX = hasScrollX ? extend(scrollBar, { direction: 'x', overflow: x, scrollBy, scrollRef, sizeRef }) : null;
  const scrollBarY = hasScrollY ? extend(scrollBar, { direction: 'y', overflow: y, scrollBy, scrollRef, sizeRef }) : null;

  return children ? gather([
    use(Block, {contain: true, direction, children}),
    scrollBarX,
    scrollBarY,
  ], Resume) : null;
}, 'Overflow');
