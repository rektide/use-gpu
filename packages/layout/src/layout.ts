import type { LiveComponent, LiveElement, PropsWithChildren } from '@use-gpu/live';
import type { XY, XYZW, Rectangle } from '@use-gpu/core';
import type { Placement } from '@use-gpu/parse';
import type { PointerEvent, WheelEvent } from '@use-gpu/workbench';
import type { LayoutElement, LayoutPicker, LayoutPickMode } from './types';

import { parsePlacement } from '@use-gpu/parse';
import { useProp } from '@use-gpu/traits/live';
import { memo, provide, gather, yeet, keyed, fragment, useCallback, useContext, useMemo, useOne } from '@use-gpu/live';
import { schemaToArchetype } from '@use-gpu/core';
import {
  Inspector,
  LayoutContext,
  QueueReconciler,
  useCanvasEvents,
  useForceUpdate,
  useInspectable,
  useInspectHoverable,
  useInspectorSelect,
  usePickingId,
  usePointerCapture,
} from '@use-gpu/frame';

import {
  DebugContext, ViewContext,
  useTransformContext,
  useShader,
  LayerReconciler,
  UI_SCHEMA,
} from '@use-gpu/workbench';

import { chainTo } from '@use-gpu/shader/wgsl';
import { getLayoutPosition } from '@use-gpu/wgsl/layout/layout.wgsl';

import { INSPECT_STYLE } from './lib/constants';

import { mat4, vec2, vec3 } from 'gl-matrix';

export type LayoutProps = PropsWithChildren<{
  width?: number,
  height?: number,
  placement?: Placement,
  inspect?: boolean,
  render?: () => LiveElement,
}>;

const DEFAULT_PLACEMENT = vec2.fromValues(1, 1);

export const Layout: LiveComponent<LayoutProps> = memo((props: LayoutProps) => {
  const {width, height, render, children} = props;
  const placement = useProp(props.placement, parsePlacement, DEFAULT_PLACEMENT);

  const inspect = useInspectable();
  const hovered = useInspectHoverable();

  // Remove X/Y flip from layout
  const layout = useContext(LayoutContext);
  const [l, t, r, b] = layout;
  const left = Math.min(l, r);
  const top = Math.min(t, b);
  let right = Math.max(l, r);
  let bottom = Math.max(t, b);
  if (width != null) right = left + width;
  if (height != null) bottom = top + height;

  const view = (
    provide(LayoutContext, [left, top, right, bottom], children ?? (render ? render() : null))
  );

  return gather(view, Resume(placement, inspect, hovered));
}, 'Layout');

const Resume = (placement: vec2, inspect: Inspector, hovered: boolean) => (els: LayoutElement[]) => {
  const layout = useContext(LayoutContext);
  const {layout: {inspect: toggleInspect}} = useContext(DebugContext);

  const [l, t, r, b] = layout;
  const left = Math.min(l, r);
  const top = Math.min(t, b);
  const w = Math.abs(r - l);
  const h = Math.abs(b - t);
  const into = [w, h, w, h] as XYZW;

  const pickers: LayoutPicker[] = [];
  const sizes: XY[] = [];
  const offsets: XY[] = [];

  let {transform} = useTransformContext();

  // Global X/Y flip
  const flip = useOne(() => [0, 0] as XY);
  flip[0] = (l > r) ? l + r : 0;
  flip[1] = (t > b) ? b + t : 0;

  // Global X/Y shift
  const shift = useOne(() => [0, 0] as XY);
  shift[0] = (placement[0] - 1.0) / 2 * into[0];
  shift[1] = (placement[1] - 1.0) / 2 * into[1];

  const bound = useShader(getLayoutPosition, [flip, shift]);
  transform = useMemo(() => transform ? chainTo(transform, bound) : bound, [transform, bound]);

  // Render children into root container
  const out = [] as LiveElement[];
  for (const {margin, fit, absolute} of els) {
    const {
      size,
      render,
      pick,
    } = fit(into);

    const [w, h] = absolute ? into : size;
    const [ml, mt] = margin;
    const layout = [left + ml, top + mt, left + ml + w, top + mt + h] as Rectangle;

    sizes.push([w, h]);
    offsets.push([left + ml, top + mt]);

    if (pick) pickers.push((x: number, y: number, mode: LayoutPickMode) =>
      pick(x, y, layout[0], layout[1], layout[2], layout[3], mode));

    const el = render(layout, layout, 0, null, null, transform);

    if (Array.isArray(el)) out.push(...el);
    else if (el) out.push(el);
  }

  // Picking goes front-to-back
  pickers.reverse();

  // Inspectable layout
  inspect({
    layout: {
      into,
      size: into,
      sizes,
      offsets,
    },
  });

  const {quote} = LayerReconciler;
  if (hovered) {
    const attributes = {
      rectangle: layout,
      uv: [0, 0, 1, 1],
      repeat: 0,
      ...INSPECT_STYLE.parent,
    };

    out.push(quote(yeet({
      count: 1,
      archetype: schemaToArchetype(UI_SCHEMA, attributes),
      attributes,
      transform,
    })));
  }

  // Add scroll listener
  out.push(keyed(Scroller, -2, pickers, flip, shift));

  // Interactive inspect handler
  if (toggleInspect) out.push(keyed(Inspect, -1, pickers, flip, shift));

  return fragment(out);
};

const screenToView = (inverseProjectionMatrix: mat4, u: number, v: number) => {
  const vec = vec3.fromValues(u * 2 - 1, 1 - v * 2, 0.5);
  vec3.transformMat4(vec, vec, inverseProjectionMatrix);
  return [vec[0], vec[1]];
};

export const Scroller = (pickers: any[], flip: [number, number], shift: [number, number]) => {
  const { uniforms: viewUniforms } = useContext(ViewContext);
  const {
    inverseProjectionMatrix,
  } = viewUniforms;

  const {beginCapture} = usePointerCapture();
  const id = usePickingId();

  const [version, forceUpdate] = useForceUpdate();

  const toXY = useCallback((event: PointerEvent | WheelEvent) => {
    const {current: matrix} = inverseProjectionMatrix;

    const [px, py] = screenToView(matrix, event.u, event.v);
    let x = px - shift[0];
    let y = py - shift[1];
    if (flip[0]) x = flip[0] - x;
    if (flip[1]) y = flip[1] - y;

    return [x, y];
  }, [inverseProjectionMatrix, shift, flip]);

  const wheel = useCallback((event: WheelEvent) => {
    const [x, y] = toXY(event);

    for (const picker of pickers) {
      const picked = picker(x, y, 'scroll');
      if (!picked) continue;

      const {handlers} = picked;
      if (!handlers) continue;

      const {wheel} = handlers;
      if (wheel) {
        wheel(event, x, y);
        forceUpdate();
        return;
      }
    }
  }, [toXY, pickers, forceUpdate]);

  const pointerDown = useCallback((event: PointerEvent) => {
    const [x, y] = toXY(event);
    const {pickId} = event;

    for (const picker of pickers) {
      const picked = picker(x, y, 'pointer');
      if (!picked) continue;

      const {id, handlers} = picked;
      if (!handlers) continue;

      const {pointerDown} = handlers;
      if (pointerDown) {
        beginCapture({ pickId, pickIndex: id });
        pointerDown(event, x, y);
        forceUpdate();
        return;
      }
    }
  }, [toXY, pickers, forceUpdate, beginCapture, id]);

  const pointerMove = useCallback((event: PointerEvent) => {
    const [x, y] = toXY(event);
    const {pickIndex} = event;

    for (const picker of pickers) {
      const picked = pickIndex ? picker(pickIndex, 0, 'id') : picker(x, y, 'pointer');
      if (!picked) continue;

      const {handlers} = picked;
      if (!handlers) continue;

      const {pointerMove} = handlers;
      if (pointerMove) {
        pointerMove(event, x, y);
        forceUpdate();
        return;
      }
    }
  }, [toXY, pickers, forceUpdate]);

  const pointerUp = useCallback((event: PointerEvent | WheelEvent) => {
    const [x, y] = toXY(event);
    const {pickIndex} = event;

    for (const picker of pickers) {
      const picked = pickIndex ? picker(pickIndex, 0, 'id') : picker(x, y, 'pointer');
      if (!picked) continue;

      const {handlers} = picked;
      if (!handlers) continue;

      const {pointerUp} = handlers;
      if (pointerUp) {
        pointerUp(event, x, y);
        forceUpdate();
        return;
      }
    }
  }, [toXY, pickers, forceUpdate]);

  const callbacks = useMemo(() => ({
    pointerDown,
    pointerMove,
    pointerUp,
    wheel,
  }), [
    pointerDown,
    pointerMove,
    pointerUp,
    wheel,
  ]);

  const handlers = useCanvasEvents(-id, callbacks);

  const {signal} = QueueReconciler;
  const s = useOne(() => signal(), version);

  return [s, handlers];
};

export const Inspect = (pickers: any[], flip: [number, number], shift: [number, number]) => {
  const { uniforms: viewUniforms } = useContext(ViewContext);
  const {
    inverseProjectionMatrix,
  } = viewUniforms;

  const setHighlight = useInspectorSelect();

  const toXY = useCallback((event: PointerEvent | WheelEvent) => {
    const {current: matrix} = inverseProjectionMatrix;

    const [px, py] = screenToView(matrix, event.u, event.v);
    let x = px - shift[0];
    let y = py - shift[1];
    if (flip[0]) x = flip[0] - x;
    if (flip[1]) y = flip[1] - y;

    return [x, y];
  }, [inverseProjectionMatrix, flip, shift]);

  const pointerEvent = useCallback((event: PointerEvent) => {
    const [x, y] = toXY(event);

    for (const picker of pickers) {
      const picked = event.pickIndex ? picker(event.pickIndex, 0, 'id') : picker(x, y, 'inspect');
      if (!picked) continue;

      const {id} = picked;
      setHighlight(id, event.buttons.left);
      return;
    }
  }, [toXY, pickers, setHighlight]);

  const callbacks = useMemo(() => ({
    pointerDown: pointerEvent,
    pointerMove: pointerEvent,
  }), [
    pointerEvent,
  ]);

  const id = usePickingId();
  const handlers = useCanvasEvents(-id, callbacks);

  return handlers;
}
