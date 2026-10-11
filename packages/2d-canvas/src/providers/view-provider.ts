import type { LiveComponent, PropsWithChildren, Ref } from '@use-gpu/live';
import type { XY } from '@use-gpu/core';

import { provide, makeContext, useCallback, useContext, useNoContext, useMemo, useOne, useNoOne } from '@use-gpu/live';
import { mat3, vec2 } from 'gl-matrix';

import { QueueReconciler, useInspectable, ViewFrameContext } from '@use-gpu/frame';

export type ViewUniforms = {
  projectionViewMatrix: Ref<mat3>,
  projectionMatrix: Ref<mat3>,
  viewMatrix: Ref<mat3>,
  inverseProjectionViewMatrix: Ref<mat3>,
  inverseProjectionMatrix: Ref<mat3>,
  inverseViewMatrix: Ref<mat3>,
  viewPosition: Ref<vec2>,
  viewResolution: Ref<vec2>,
  viewSize: Ref<vec2>,
  viewPixelRatio: Ref<number>,
  viewWorldScale: Ref<number>,
};

export const makeViewUniforms = () => ({
  projectionViewMatrix: { current: mat3.create() },
  projectionMatrix: { current: mat3.create() },
  viewMatrix: { current: mat3.create() },
  inverseProjectionViewMatrix: { current: mat3.create() },
  inverseProjectionMatrix: { current: mat3.create() },
  inverseViewMatrix: { current: mat3.create() },
  viewPosition: { current: vec2.create() },
  viewResolution: { current: vec2.create() },
  viewSize: { current: vec2.create() },
  viewPixelRatio: { current: 0 },
  viewWorldScale: { current: 0 },
});

const {signal} = QueueReconciler;

const DEFAULT_VIEW_CONTEXT = {
  pick: () => [0, 0] as XY,
  uniforms: makeViewUniforms(),
} as ViewContextProps;

export const ViewContext = makeContext<ViewContextProps>(DEFAULT_VIEW_CONTEXT, 'ViewContext');

export type ViewContextProps = {
  pick: (event: PointerEvent) => XY,
  uniforms: ViewUniforms,
};

export type ViewProviderProps = PropsWithChildren<{
  uniforms?: Record<string, Ref<any>>,
}>;

export const ViewProvider: LiveComponent<ViewProviderProps> = (props: ViewProviderProps) => {
  const {
    frame = 0,
    uniforms: maybeUniforms,
    module,
    type,

    children,
  } = props;

  const inspect = useInspectable();

  const {pick, uniforms} = useViewUniforms(maybeUniforms);

  const context = useMemo(() => ({
    pick,
    uniforms,
  }), [pick, uniforms]);

  inspect({
    view: uniforms,
  });

  return [
    signal(),
    provide(ViewFrameContext, frame,
      provide(ViewContext, context, children),
    )
  ];
};

export const useViewContext = () => useContext(ViewContext);
export const useNoViewContext = () => useNoContext(ViewContext);

export const useViewUniforms = (
  maybeUniforms?: Record<string, any>,
) => {
  const uniforms = (maybeUniforms ? (useNoOne(), maybeUniforms) : useOne(makeViewUniforms)) as ViewUniforms;

  const pick = useCallback((e: PointerEvent) => {
    const {
      inverseProjectionViewMatrix: {current: ipvm},
      viewPixelRatio: {current: vpr},
    } = uniforms;

    const {x, y} = e;
    const vp = vec2.fromValues(x * vpr, y * vpr);
    vec2.transformMat3(vp, vp, ipvm);

    return vp;
  });

  return {pick, uniforms};
};

export const updateViewProjection = (uniforms: ViewUniforms, projection?: mat3, view?: mat3, position?: vec4, nearFar?: vec2) => {
  const {
    viewMatrix,
    viewNearFar,
    viewPosition,
    projectionMatrix,
    projectionViewMatrix,
    projectionViewFrustum,
    inverseViewMatrix,
    inverseProjectionMatrix,
    inverseProjectionViewMatrix,
  } = uniforms;

  if (projection) {
    projectionMatrix.current = projection;
    mat3.invert(inverseProjectionMatrix.current, projectionMatrix.current);
  }
  if (view) {
    viewMatrix.current = view;
    mat3.invert(inverseViewMatrix.current, viewMatrix.current);
  }

  if (projection || view) {
    mat3.multiply(projectionViewMatrix.current, projectionMatrix.current, viewMatrix.current);
    mat3.invert(inverseProjectionViewMatrix.current, projectionViewMatrix.current);
  }

  if (position) viewPosition.current = position;
  else if (view) {
    viewPosition.current[0] = 0;
    viewPosition.current[1] = 0;
    vec2.transformMat3(viewPosition.current as vec2, viewPosition.current as vec2, inverseViewMatrix.current);
  }
};

export const updateViewSize = (
  uniforms: ViewUniforms,
  width: number,
  height: number,
  dpi?: number,
  viewScale?: number,
) => {
  const {
    viewSize,
    viewResolution,
    viewPixelRatio,
    viewWorldScale,
  } = uniforms;

  if (width != null && height != null) {
    viewSize.current = vec2.fromValues(width, height);
    viewResolution.current = vec2.fromValues(1 / width, 1 / height);
  }

  viewPixelRatio.current = dpi ?? 1;
  viewWorldScale.current = viewScale ?? 1;
};
