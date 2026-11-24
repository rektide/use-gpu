import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { GPUGeometry, TextureSource } from '@use-gpu/core';

import React, { Gather, useMemo, useOne, useState } from '@use-gpu/live';
import { distanceToFrustum, makeFrustumPlanes, makeProjectionMatrix } from '@use-gpu/core';
import { mat4, vec3 } from 'gl-matrix';

import {
  Pass, LinearRGB,
  GeometryData, ImageCubeTexture,
  OrbitCamera,
  AABBHelper,
  BasicMaterial,

  makeSphereGeometry,
  useShader,
} from '@use-gpu/workbench';
import {
  Cursor,
  GizmoMatrix,
  OrbitControls,
} from '@use-gpu/interact';

import {
  Scene, Node, Mesh,
} from '@use-gpu/scene';

import { InfoBox } from '../../ui/info-box';

export const DebugFrustumPage: LC = () => {
  const geometry = useOne(() => makeSphereGeometry({ width: 2, uvw: true, detail: [8, 16] }));

  const [matrix, setMatrix] = useState(() => mat4.create());

  const fov = 60 * Math.PI / 180;
  const near = 1;
  const far = 3;

  const [projection] = useMemo(
    () => makeProjectionMatrix(1, 1, fov, near, far, 1, 1),
    [fov, near, far]
  );
  
  const view = useMemo(() => {
    const m = mat4.create();
    mat4.invert(m, matrix);
    return m;
  }, [matrix]);

  const pvm = useMemo(() => {
    const m = mat4.create();
    mat4.multiply(m, projection, view);
    return m;
  }, [projection, view]);

  const frustum = useMemo(
    () => makeFrustumPlanes(pvm),
    [pvm]
  );
  
  const d = distanceToFrustum(frustum, 0, 0, 0);
  const culled = d < -1;

  return (<>
    <InfoBox>Frustum culling test case.</InfoBox>
    <Gather
      children={[
        <GeometryData {...geometry} />,
      ]}
      then={([
        mesh,
      ]: [
        GPUGeometry,
      ]) => {
        return (
          <LinearRGB tonemap="aces">
            <Cursor cursor='move' />
            <Camera>
              <Pass picking>

                <Scene>
                  <Mesh mesh={mesh} mode={culled ? 'debug' : undefined} />
                  <AABBHelper into={pvm} min={[-1, -1, 0]} max={[1, 1, 1]} />
                  <GizmoMatrix
                    axes
                    move
                    rotate
                    scale
                    value={matrix}
                    onChange={setMatrix}
                  />
                </Scene>

              </Pass>
            </Camera>
          </LinearRGB>
        );
      }}
    />
  </>);
};

const Camera = ({children}: PropsWithChildren<object>) => (
  <OrbitControls
    radius={5}
    bearing={0.5}
    pitch={0.3}
    render={(radius: number, bearing: number, pitch: number, target: vec3) =>
      <OrbitCamera
        radius={radius}
        bearing={bearing}
        pitch={pitch}
        target={target}
      >
        {children}
      </OrbitCamera>
    }
  />
);
