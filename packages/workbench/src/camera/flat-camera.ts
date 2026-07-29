import type { LiveComponent, PropsWithChildren } from '@use-gpu/live';
import type { Rectangle } from '@use-gpu/core';

import { use, provide, deprecated, useContext, useOne, useMemo, incrementVersion } from '@use-gpu/live';
import { makeOrthogonalMatrix, makeViewUniforms, updateViewProjection, updateViewSize } from '@use-gpu/core';
import { LayoutContext, RenderContext } from '@use-gpu/frame';

import { ViewProvider } from '../providers/view-provider';
import { mat4, vec2, vec3, vec4 } from 'gl-matrix';

const DEFAULT_FLAT_CAMERA = {
  near: 100,
  far: -100,
  focus: 1,
};

export type FlatCameraProps = PropsWithChildren<{
  x?: number,
  y?: number,
  zoom?: number,

  focus?: number,
  scale?: number | null,
  relative?: boolean,

  near?: number,
  far?: number,
}>;

const INF_POSITION = vec4.fromValues(0, 0, 1, 0);

export const FlatCamera: LiveComponent<FlatCameraProps> = (props) => {
  const {
    x = 0,
    y = 0,
    zoom = 1,
    scale = null,
    relative = false,
    focus = DEFAULT_FLAT_CAMERA.focus,
    near = DEFAULT_FLAT_CAMERA.near,
    far = DEFAULT_FLAT_CAMERA.far,
    children,
  } = props;

  const {
    width,
    height,
    pixelRatio,
  } = useContext(RenderContext);

  const [layout, viewM, relM, ratio] = useMemo(() => {
    const unit = scale != null ? height / pixelRatio / scale : 1;
    const ratio = unit * pixelRatio;

    const w = Math.floor(width / ratio);
    const h = Math.floor(height / ratio);
    const a = width / height;

    let left, right, top, bottom;
    if (relative) {
      left = -a;
      right = a;
      top = 1;
      bottom = -1;
    }
    else {
      left = 0;
      top = 0;
      right = w;
      bottom = h;
    }

    const layout = [left, top, right, bottom] as Rectangle;
    const view = makeOrthogonalMatrix(0, w, h, 0, near, far);
    const rel = makeOrthogonalMatrix(-a, a, -1, 1, -1, 1);

    if (relative) {
      mat4.invert(rel, rel);
      mat4.multiply(rel, rel, view);
      mat4.invert(rel, rel);
    }

    return [layout, view, relative ? rel : undefined, ratio];
  }, [scale, width, height, far, near, relative, pixelRatio]);

  const uniforms = useOne(makeViewUniforms);

  const pannedM = useMemo(() => {
    const r = relative ? pixelRatio : 1;

    const m = mat4.create();
    mat4.scale(m, m, vec3.fromValues(zoom, zoom, 1));
    mat4.translate(m, m, vec3.fromValues(x * r, y * r, 0));

    mat4.multiply(m, viewM, m);
    return m;
  }, [viewM, pixelRatio, relative, x, y, zoom]);

  const viewHeight = Math.abs(layout[3] - layout[1]) / 2.0;

  updateViewProjection(uniforms, pannedM, relM, INF_POSITION, vec2.fromValues(near, far));
  updateViewSize(uniforms, width, height, ratio, (relative ? 2 / height : 1) / zoom / pixelRatio, focus * zoom, viewHeight / (far - near));

  const frameRef = useOne(() => ({current: 0}));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useMemo(() => frameRef.current = incrementVersion(frameRef.current), [...pannedM]);

  return use(ViewProvider, {
    frame: frameRef.current,
    uniforms,
    children: provide(LayoutContext, layout, children),
  });
};

export const Flat = deprecated(FlatCamera, 'Flat');
