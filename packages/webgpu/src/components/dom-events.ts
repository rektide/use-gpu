import type { ArrowFunction, Ref, LiveComponent, PropsWithChildren } from '@use-gpu/live';
import type { XY } from '@use-gpu/core';

import { proxy } from '@use-gpu/core';
import { use, memo, useMemo, useOne, useResource } from '@use-gpu/live';
import { EventProvider, useRenderContext } from '@use-gpu/frame';
import { usePickingContext } from '@use-gpu/workbench';

import { DOM_EVENT_PROPS } from './dom-props';

const WHEEL_STEP = 120;
const PIXEL_STEP = 10;
const DELTA_MULTIPLIER = [1, 4, 80];

export type DOMEventsProps = PropsWithChildren<{
  element: HTMLElement,
  autofocus?: boolean,
  capture?: boolean,
}>;

const handlePointerCapture = (autofocus?: boolean) => (e: PointerEvent) => {
  try {
    if (autofocus) (e.target as any)?.focus();
    (e.target as any)?.setPointerCapture?.(e.pointerId);
    // eslint-disable-next-line
  } catch (e) {};
};

const handlePreventDefault = (e: Event) => {
  e.preventDefault();
};

const makeLastPosRef = () => ({current: null as XY | null});
const makeMoveRef = () => ({current: [0, 0] as XY});

export const DOMEvents: LiveComponent<DOMEventsProps> = memo((props: DOMEventsProps) => {
  const {element, autofocus, capture, children} = props;

  // Make canvas DOM-focusable
  useResource((dispose) => {
    if (element.tabIndex !== -1) return;

    element.setAttribute('tabIndex', '0');
    element.style.setProperty('outline', 'none');

    if (autofocus) element.focus();

    dispose(() => {
      element.setAttribute('tabIndex', '-1');
      element.style.setProperty('outline', '');
    });
  }, [autofocus]);

  // Pointer lock API
  const pointerLock = useMemo(() => ({
    hasLock: () => document.pointerLockElement === element,
    beginLock: async () => {
      if (document.pointerLockElement === element) return;
      // eslint-disable-next-line
      try { await element.requestPointerLock(); } catch (e) {};
    },
    endLock: async () => {
      // eslint-disable-next-line
      try { document.exitPointerLock() } catch (e) {};
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [element, document.pointerLockElement]);

  // Track mouse motion to harmonize across browsers
  const lastPosRef = useOne(makeLastPosRef);
  const moveRef = useOne(makeMoveRef);
  const gestureRef = useOne(makeMoveRef);

  // Scale to render buffer size in case canvas is transformed
  const {
    width,
    height,
    pixelRatio,
  } = useRenderContext();

  const scaleRef = useOne(makeMoveRef);
  scaleRef.current[0] = width / pixelRatio;
  scaleRef.current[1] = height / pixelRatio;

  // Event capturing mode
  const domCaptureOptions = useOne(() => ({capture: !!capture}), capture);
  const subscribeEvent = useMemo(() => (
    makeDOMSubscriber(element, domCaptureOptions, moveRef, gestureRef, scaleRef)
  ), [element, domCaptureOptions, moveRef, gestureRef, scaleRef]);

  const {pointerDown, pointerMove, pointerOut} = useMemo(() => {
    const pointerDown = (e: any) => {
      const {current: gesture} = gestureRef;
      gesture[0] = 0;
      gesture[1] = 0;

      handlePointerCapture(autofocus)(e);
    };

    const pointerMove = (e: any) => {
      const {current: last} = lastPosRef;
      const {current: move} = moveRef;
      const {current: gesture} = gestureRef;

      if (pointerLock.hasLock()) {
        // During pointer-lock, use native movement X/Y
        move[0] = e.nativeEvent.movementX || 0;
        move[1] = e.nativeEvent.movementY || 0;
        if (e.buttons) {
          gesture[0] += Math.abs(move[0]);
          gesture[1] += Math.abs(move[1]);
        }
        return;
      }

      if (last) {
        // Otherwise measure it ourselves to deal with browser inconsistencies
        const [x, y] = last;
        move[0] = e.clientX - x;
        move[1] = e.clientY - y;
        last[0] = e.clientX;
        last[1] = e.clientY;
        if (e.buttons) {
          gesture[0] += Math.abs(move[0]);
          gesture[1] += Math.abs(move[1]);
        }
      }
      else {
        move[0] = 0;
        move[1] = 0;
        gesture[0] = 0;
        gesture[1] = 0;
        lastPosRef.current = [e.clientX, e.clientY];
      }
    };
    const pointerOut = () => {
      lastPosRef.current = null;
    };
    return {pointerDown, pointerMove, pointerOut};
    // Refs are not deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autofocus, pointerLock]);

  useHandler(subscribeEvent, 'pointerDown', pointerDown);
  useHandler(subscribeEvent, 'pointerMove', pointerMove);
  useHandler(subscribeEvent, 'pointerOut', pointerOut);
  useHandler(subscribeEvent, 'touchMove', handlePreventDefault);
  useHandler(subscribeEvent, 'contextMenu', handlePreventDefault);

  // Read ID from picking buffer
  const pickingContext = usePickingContext();
  const pickPoint = pickingContext?.samplePoint;

  return use(EventProvider, {subscribeEvent, pickPoint, pointerLock, children});
}, 'DOMEvents');

const useHandler = (subscribe: ArrowFunction, type: string, handler: ArrowFunction) => {
  useResource((dispose) => dispose(subscribe(type, handler)), [type, handler]);
};

const makeDOMSubscriber = (
  el: HTMLElement,
  domCaptureOptions: any,
  moveRef: Ref<XY>,
  gestureRef: Ref<XY>,
  scaleRef: Ref<XY>,
) => (
  type: string,
  handler: ArrowFunction,
) => {
  const t = type.toLowerCase();
  const f = (e: Event) => {
    const {current: move} = moveRef;
    const {current: gesture} = gestureRef;
    const {current: scale} = scaleRef;

    const decorate = type === 'wheel' ? harmonizeWheelProps : undefined;
    const extra = decorate?.(e);

    const ev = makeSyntheticEvent(el, e, extra, move, gesture, scale);
    handler(ev);
  };

  if (t === 'wheel') return subscribeDOMWheelEvent(el, f, domCaptureOptions);

  el.addEventListener(t, f, domCaptureOptions);
  return () => {
    el.removeEventListener(t, f, domCaptureOptions);
  };
}

const subscribeDOMWheelEvent = (
  el: HTMLElement,
  handler: ArrowFunction,
  domCaptureOptions: any,
) => {
  const onDOMMouseScroll = (e: any) => {
    el.removeEventListener('wheel', handler, domCaptureOptions);
    handler(e);
  };

  el.addEventListener('DOMMouseScroll', onDOMMouseScroll, domCaptureOptions);
  el.addEventListener('wheel', handler, domCaptureOptions);

  return () => {
    el.removeEventListener('DOMMouseScroll', onDOMMouseScroll, domCaptureOptions);
    el.removeEventListener('wheel', handler, domCaptureOptions);
  };
}

const makeSyntheticEvent = (
  element: HTMLElement,
  nativeEvent: any,
  extra?: Record<string, any>,
  move?: XY,
  gesture?: XY,
  scale?: XY,
) => {
  const {key, type, clientX, clientY} = nativeEvent;

  const button = toButton(nativeEvent.button);
  const buttons = toButtons(nativeEvent.buttons);

  const preventDefault = () => {
    nativeEvent.preventDefault();
    event.defaultPrevented = true;
  };

  const stopPropagation = () => {
    nativeEvent.stopPropagation();
    event.propagationStopped = true;
  };

  const mapped: Record<string, any> = {};
  const event: Record<string, any> = {
    nativeEvent,
    button,
    buttons,
    preventDefault,
    stopPropagation,
    defaultPrevented: false,
    propagationStopped: false,
  };

  for (const k of DOM_EVENT_PROPS) if (k in nativeEvent) {
    let v = nativeEvent[k];
    if (typeof v === 'function') v = v.bind(nativeEvent);
    mapped[k] = () => v;
  }
  for (const k in extra) {
    event[k] = extra[k];
  }

  if (key != null) {
    event.key = key.slice(0, 1).toLowerCase() + key.slice(1);
  }

  if (type != null) {
    const t = type.split(/(?<=(key|pointer))/);
    event.type = t.length > 2 ? t[1] + t[2].slice(0, 1).toUpperCase() + t[2].slice(1) : type;
  }

  if (clientX != null && clientY != null && scale) {
    const {left, top, width, height} = element.getBoundingClientRect();
    const [renderWidth, renderHeight] = scale;

    const x = clientX - left;
    const y = clientY - top;

    event.x = x * renderWidth / width;
    event.y = y * renderHeight / height;

    event.u = x / width;
    event.v = y / height;

    if (!('moveX' in event)) {
      if (move && type === 'pointermove') {
        event.moveX = move[0];
        event.moveY = move[1];
      }
      else {
        event.moveX = 0;
        event.moveY = 0;
      }
    }

    if (!('gestureX' in event)) {
      if (gesture) {
        event.gestureX = gesture[0];
        event.gestureY = gesture[1];
      }
      else {
        event.gestureX = 0;
        event.gestureY = 0;
      }
    }
  }

  return proxy(event, mapped);
};

const toButton = (button: number) => {
  if (button === 0) return 'left';
  if (button === 1) return 'middle';
  if (button === 2) return 'right';
  return null;
};

const toButtons = (buttons: number) => ({
  left:   !!(buttons & 1),
  middle: !!(buttons & 4),
  right:  !!(buttons & 2),
});

const harmonizeWheelProps = (e: any) => {
  const {
    deltaMode, deltaX, deltaY,
    detail, axis,
    wheelDelta, wheelDeltaX, wheelDeltaY,
  } = e;

  let moveX = 0;
  let moveY = 0;
  let spinX = 0;
  let spinY = 0;

  // Wheel -> Spin
  if ('detail'      in e) { spinY =  detail; }
  if ('wheelDelta'  in e) { spinY = -wheelDelta  / WHEEL_STEP; }
  if ('wheelDeltaX' in e) { spinX = -wheelDeltaX / WHEEL_STEP; }
  if ('wheelDeltaY' in e) { spinY = -wheelDeltaY / WHEEL_STEP; }

  if (axis != null && axis === 1) {
    spinX = spinY;
    spinY = 0;
  }

  // Spin -> Move
  moveX = spinX * PIXEL_STEP;
  moveY = spinY * PIXEL_STEP;

  // Wheel -> Move
  const multiplier = DELTA_MULTIPLIER[deltaMode || 0];
  if ('deltaX' in e) { moveX = deltaX * multiplier; }
  if ('deltaY' in e) { moveY = deltaY * multiplier; }

  // Move -> Spin
  spinX ||= Math.sign(moveX);
  spinY ||= Math.sign(moveY);

  return {
    type: 'wheel',
    moveX,
    moveY,
    spinX,
    spinY,
  };
};
