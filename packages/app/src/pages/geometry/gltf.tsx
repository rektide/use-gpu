import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { TextureSource } from '@use-gpu/core';
import type { GLTF } from '@use-gpu/gltf';

import React, { Gather } from '@use-gpu/live';
import { vec3 } from 'gl-matrix';

import {
  LinearRGB, Pass, LoadingSpinner,
  OrbitCamera,
  PrefilteredEnvMap, Environment,
  PointLight,
} from '@use-gpu/workbench';
import {
  Animate,
  Suspense,
} from '@use-gpu/frame';
import {
  Cursor,
  OrbitControls,
} from '@use-gpu/interact';

import { GLTFData, GLTFModel } from '@use-gpu/gltf';
import { Scene, Node } from '@use-gpu/scene';

import { EnvMapControls } from '../../ui/envmap-controls';
import { InfoBox } from '../../ui/info-box';

const SHADOW_MAP_POINT = {
  size: [2048, 2048],
  depth: [0.1, 50],
  bias: [0, 1/2048, 1/16],
  blur: 4,
};

const animationLight1 = [
  {time: 0, value: [6, 4, 2]},
  {time: 4, value: [4, 2, 10]},
  {time: 8, value: [-1, 4, 4]},
  {time: 12, value: [6, 4, 2]},
];

const animationLight2 = [
  {time: 0, value: [-2, 4, -6]},
  {time: 3, value: [-4, 3, -4]},
  {time: 6, value: [-8, 3, -2]},
  {time: 9, value: [-2, 4, -6]},
];

export const GeometryGLTFPage: LC = () => {

  const root = document.querySelector('#use-gpu .canvas');

  return (<>
    <InfoBox>Load a .glb model using the GLTF package. Supports PBR materials.</InfoBox>
    <EnvMapControls hasModel hasTonemap container={root} render={({tonemap, preset, map, model, position, scale}) => (
      <Gather
        children={[
          <Gather
            children={<Suspense>{map}</Suspense>}
            then={([texture]: TextureSource[]) => (
              <PrefilteredEnvMap
                texture={texture}
              />
            )}
          />
        ]}
        then={([cubeMap]: TextureSource[]) => (
          <LinearRGB tonemap={tonemap} gain={3}>
            <Cursor cursor='move' />
            <Camera>
              <Pass lights shadows ssao={1}>
                <Animate
                  loop
                  delay={0}
                  keyframes={animationLight1}
                  prop='position'
                >
                  <PointLight position={[10, 20, 30]} color={[0.5, 0.1, 0.25]} intensity={100} shadowMap={SHADOW_MAP_POINT} debug />
                </Animate>

                <Animate
                  loop
                  delay={0}
                  keyframes={animationLight2}
                  prop='position'
                >
                  <PointLight position={[10, 20, 30]} color={[0.15, 0.5, 1.0]} intensity={100} shadowMap={SHADOW_MAP_POINT} debug />
                </Animate>

                <Environment map={cubeMap} preset={preset} gain={0.65}>
                  <Scene>
                    <Node position={position} scale={scale}>
                      <GLTFData url={model} fallback={<LoadingSpinner />}>{
                        (gltf: GLTF) => <GLTFModel gltf={gltf} />
                      }</GLTFData>
                    </Node>
                  </Scene>
                </Environment>
              </Pass>
            </Camera>
          </LinearRGB>
        )}
      />
    )}/>
  </>);
};

const Camera = ({children}: PropsWithChildren<object>) => (
  <OrbitControls
    radius={3}
    bearing={0.5}
    pitch={0.3}
    render={(radius: number, bearing: number, pitch: number, target: vec3) =>
      <OrbitCamera
        radius={radius}
        bearing={bearing}
        pitch={pitch}
        target={target}
        scale={1080}
      >
        {children}
      </OrbitCamera>
    }
  />
);
