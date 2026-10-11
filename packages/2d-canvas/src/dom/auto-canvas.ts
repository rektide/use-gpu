import type { LiveComponent, LiveElement } from '@use-gpu/live';

import { use, useResource, useNoResource } from '@use-gpu/live';

import { CursorProvider, DOMEvents } from '@use-gpu/frame';

import { AutoSize } from './auto-size';
import { Canvas } from './canvas';

// Given a DOM selector, adopt a <canvas>, or create one inside any other tag.
export const makeOrAdoptCanvas = (selector: string): [HTMLCanvasElement, () => void] => {

  const el = document.querySelector(selector);
  if (!el) throw new Error(`Cannot find ${selector} in DOM`);

  const {tagName} = el;
  if (tagName === 'CANVAS') return [el as HTMLCanvasElement, () => {}];

  const canvas = document.createElement('canvas');
  el.appendChild(canvas);

  return [canvas, () => el.removeChild(canvas)];
};

export type AutoCanvasProps = {
  /** Adopt HTML canvas */
  canvas?: HTMLCanvasElement,
  /** Adopt from, or create HTML canvas in CSS selector */
  selector?: string,

  /** Canvas background */
  backgroundColor?: ColorLike,

  /** Autofocus keyboard on canvas */
  autofocus?: boolean,
  /** Enable DOM events */
  events?: boolean,

  children?: LiveElement,
};

export const AutoCanvas: LiveComponent<AutoCanvasProps> = (props) => {
  const {
    selector,
    children,
    events = true,
    autofocus = false,
    ...rest
  } = props;

  let {canvas} = props;
  if (!canvas && selector != null) {
    canvas = useResource((dispose) => {
      const [c, d] = makeOrAdoptCanvas(selector);
      dispose(d);
      return c;
    }, [selector]);
  }
  else {
    useNoResource();
  }
  if (!canvas) throw new Error(`Cannot find canvas '${selector ?? props.canvas}'`);

  let view = children;
  if (events) view = (
    use(DOMEvents, {
      autofocus,
      element: canvas,
      children:
        use(CursorProvider, {
          element: canvas,
          children: view,
        })
    })
  );

  return (
    use(AutoSize, {
      canvas,
      children: (width: number, height: number, pixelRatio: number) =>
        use(Canvas, {
          ...rest,
          width,
          height,
          pixelRatio,
          canvas,
          children: view
        })
    })
  );
}