import type { LiveComponent, LiveElement } from '@use-gpu/live';
import type { VectorLike } from '@use-gpu/core';
import type { PointerEvent, WheelEvent } from '@use-gpu/frame';

import { useProp } from '@use-gpu/traits/live';
import { parseVec3 } from '@use-gpu/parse';
import { useContext, useCallback, useMemo, useHooks, useState, getRenderProp } from '@use-gpu/live';
import { makeOrbitMatrix } from '@use-gpu/core';
import { clamp } from '@use-gpu/math';
import {
  useCanvasEvents,
  usePickingId,
  usePointerCapture,
  LayoutContext,
} from '@use-gpu/frame';
import { useShaderRef } from '@use-gpu/workbench';

import { useDerivedState } from '../hooks/useDerivedState';

import { matchActionBindings } from '../util/hdi';
import { ActionMap } from '../types';
import { mat4, vec3 } from 'gl-matrix';

const π = Math.PI;
const maybeClamp = (x: number, a?: number, b?: number) => {
  if (a != null) x = Math.max(x, a);
  if (b != null) x = Math.min(x, b);
  return x;
};

export const ORBIT_CONTROLS_DEFAULT: ActionMap = {
  move: [
    {button: 'right'},
    {button: 'left', modifiers: ['shift']},
  ],
  rotate: [
    {button: 'left', notModifiers: ['shift']},
  ],
  zoom: [
    {wheel: true},
  ],
};

export type OrbitControlsProps = {
  radius?: number,
  bearing?: number,
  pitch?: number,
  roll?: number,
  target?: VectorLike,
  version?: number,

  actionBindings?: ActionMap,

  radiusSpeed?: number,
  bearingSpeed?: number,
  pitchSpeed?: number,
  moveSpeed?: number,

  dragThreshold?: number,

  minRadius?: number,
  maxRadius?: number,
  minBearing?: number,
  maxBearing?: number,
  minPitch?: number,
  maxPitch?: number,

  active?: boolean,
  render?: (radius: number, bearing: number, pitch: number, target: vec3) => LiveElement,
  children?: (radius: number, bearing: number, pitch: number, target: vec3) => LiveElement,
};

export const OrbitControls: LiveComponent<OrbitControlsProps> = (props) => {
  const {
    radius: initialRadius = 1,
    bearing: initialBearing = 0,
    pitch: initialPitch = 0,
    roll = 0,
    version = 0,

    actionBindings = ORBIT_CONTROLS_DEFAULT,

    radiusSpeed  = 1/2,
    bearingSpeed = 5,
    pitchSpeed   = 5,
    moveSpeed    = 1,

    dragThreshold = 2,

    minRadius,
    maxRadius,
    minBearing,
    maxBearing,
    minPitch,
    maxPitch,

    active = true,
  } = props;

  const initialTarget = useProp(props.target, parseVec3);

  const [radius, setRadius]   = useDerivedState<number>(initialRadius, version);
  const [bearing, setBearing] = useDerivedState<number>(initialBearing, version);
  const [pitch, setPitch]     = useDerivedState<number>(initialPitch, version);
  const [target, setTarget]   = useDerivedState<vec3>(initialTarget, version);

  const layout = useContext(LayoutContext);
  const {beginCapture} = usePointerCapture();

  const [dragging, setDragging] = useState(false);

  const size = Math.min(Math.abs(layout[2] - layout[0]), Math.abs(layout[3] - layout[1]));
  const radiusRef = useShaderRef(radius);

  const matrix = useMemo(() => {
    const m = makeOrbitMatrix(radius, bearing, pitch, roll, [0, 0, 0], 1);
    m[12] = m[13] = m[14] = 0;
    mat4.invert(m, m);
    return m;
  }, [radius, bearing, pitch, roll]);
  const matrixRef = useShaderRef(matrix);

  const handleMove = useCallback((moveX: number, moveY: number) => {
    const {current: matrix} = matrixRef;
    const {current: radius} = radiusRef;

    const speed = moveSpeed * radius / size;
    const move = vec3.fromValues(moveX * speed, -moveY * speed, 0);
    vec3.transformMat4(move, move, matrix);

    setTarget(target => vec3.add(move, move, target));
  }, [moveSpeed, size, matrixRef, radiusRef, setTarget]);

  const handleRotate = useCallback((moveX: number, moveY: number) => {
    const speedX = bearingSpeed / size;
    const speedY = pitchSpeed   / size;

    const c = Math.cos(roll);
    const s = Math.sin(roll);

    const moveB = c * moveX - s * moveY;
    const moveP = s * moveX + c * moveY;

    setBearing((phi: number) => maybeClamp(phi + moveB * speedX, minBearing, maxBearing));
    setPitch((theta: number) => clamp(theta + moveP * speedY, minPitch ?? (-π/2 + 1e-5), maxPitch ?? (π/2 - 1e-5)));
  }, [roll, bearingSpeed, pitchSpeed, minBearing, maxBearing, minPitch, maxPitch, setBearing, setPitch, size]);

  const handleZoom = useCallback((spinY: number) => {
    const speedY = radiusSpeed;

    setRadius((radius: number) => maybeClamp(radius * Math.pow(2, spinY * speedY), minRadius, maxRadius))
  }, [radiusSpeed, minRadius, maxRadius, setRadius]);

  const handleEvent = useCallback((event: PointerEvent | WheelEvent) => {
    const { moveX, moveY, spinY } = event as WheelEvent;

    if (event.type === 'pointerMove' && !dragging) return;
    if (event.type === 'pointerUp') setDragging(false);

    if (matchActionBindings(event, actionBindings.move)) {
      const sign = event.type === 'wheel' ? 1 : -1;
      if (moveX || moveY) {
        handleMove(sign * moveX, sign * moveY);
      }
    }
    else if (matchActionBindings(event, actionBindings.rotate)) {
      if (moveX || moveY) {
        handleRotate(moveX, moveY);
      }
    }
    else if (matchActionBindings(event, actionBindings.zoom)) {
      const y = spinY ?? moveY;
      if (y) {
        handleZoom(y);
      }
    }
    else {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const {gestureX, gestureY} = event as PointerEvent;

    if (event.type === 'pointerDown') setDragging(true);
    if (event.type === 'pointerMove' && Math.hypot(gestureX, gestureY) >= dragThreshold) beginCapture(event);
  }, [actionBindings, handleMove, handleRotate, handleZoom, beginCapture, dragging, dragThreshold]);

  const callbacks = useMemo(() => ({
    pointerDown: handleEvent,
    pointerMove: handleEvent,
    pointerUp: handleEvent,
    wheel: handleEvent,
  }), [handleEvent]);

  const id = usePickingId();
  const handlers = useCanvasEvents(-id, callbacks);

  const render = getRenderProp(props);
  return [
    active ? handlers : null,
    useHooks(() => render?.(radius, bearing, pitch, target), [render, radius, bearing, pitch, target]),
  ];
};
