import type { LiveComponent, PropsWithChildren } from '@use-gpu/live';
import type { Rectangle } from '@use-gpu/core';

import { use, provide, deprecated, useContext, useOne, useMemo, incrementVersion } from '@use-gpu/live';
import { LayoutContext } from '@use-gpu/frame';

import { RenderContext } from '../providers/render-provider';
import { makeViewUniforms, updateViewProjection, updateViewSize, ViewProvider } from '../providers/view-provider';

import { mat3, vec2 } from 'gl-matrix';

const DEFAULT_FLAT_CAMERA = {
  focus: 1,
};

export type Flat2DCameraProps = PropsWithChildren<{
  x?: number,
  y?: number,
  zoom?: number,

  focus?: number,
  scale?: number | null,
  relative?: boolean,
}>;

export const Flat2DCamera: LiveComponent<Flat2DCameraProps> = (props) => {
  const {
    x = 0,
    y = 0,
    zoom = 1,
    scale = null,
    relative = false,
    focus = DEFAULT_FLAT_CAMERA.focus,
    children,
  } = props;

  const {
    width,
    height,
    pixelRatio,
  } = useContext(RenderContext);

  const [layout, viewM, relM, ratio, w, h] = useMemo(() => {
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

    const view = mat3.create();
    const rel = mat3.create();

    const layout = [left, top, right, bottom] as Rectangle;
    const v4 = makeOrthogonalMatrix(0, width, 0, height, 0, 1);

    view[0] = v4[0];
    view[1] = v4[1];
    view[2] = v4[3];

    view[3] = v4[4];
    view[4] = v4[5];
    view[5] = v4[7];

    view[6] = v4[12];
    view[7] = v4[13];
    view[8] = v4[15];

    if (relative) {
      const r4 = makeOrthogonalMatrix(-a, a, -1, 1, 0, 1);
      rel[0] = r4[0];
      rel[1] = r4[1];
      rel[2] = r4[3];

      rel[3] = r4[4];
      rel[4] = r4[5];
      rel[5] = r4[7];

      rel[6] = r4[12];
      rel[7] = r4[13];
      rel[8] = r4[15];

      mat3.invert(rel, rel);
      mat3.multiply(rel, rel, view);
      mat3.invert(rel, rel);
    }

    return [layout, view, rel, ratio, w, h];
  }, [scale, width, height, relative, pixelRatio]);

  const uniforms = useOne(makeViewUniforms);

  const pannedM = useMemo(() => {
    const r = relative ? pixelRatio : 1;

    const m = mat3.create();
    mat3.scale(m, m, vec2.fromValues(zoom, zoom));
    mat3.translate(m, m, vec2.fromValues(x * r, y * r));

    return m;
  }, [pixelRatio, relative, x, y, zoom]);

  const viewHeight = Math.abs(layout[3] - layout[1]) / 2.0;

  const {
    viewMatrix,
    projectionMatrix,
    projectionViewMatrix,
    inverseViewMatrix,
    inverseProjectionViewMatrix,
    viewPosition,
  } = uniforms;

  updateViewProjection(uniforms, pannedM, relM);
  updateViewSize(uniforms, width, height, ratio, (relative ? 2 / height : 1) / zoom / pixelRatio, focus * zoom, 1);

  const frameRef = useOne(() => ({current: 0}));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useMemo(() => frameRef.current = incrementVersion(frameRef.current), [...pannedM]);

  return use(ViewProvider, {
    frame: frameRef.current,
    uniforms,
    children: provide(LayoutContext, layout, children),
  });
};

export const makeOrthogonalMatrix = (
  left: number,
  right: number,
  top: number,
  bottom: number,
): mat3 => {
  const x = 2 / (right - left);
  const y = 2 / (bottom - top);

  const wx = -(right + left) / (right - left);
  const wy = -(bottom + top) / (bottom - top);

  const matrix = mat3.create();
  mat3.set(matrix,
    x,   0,  0,
    0,   y,  0,
    wx, wy,  1,
  );

  return matrix;
}
