import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { GPUGeometry, TextureSource } from '@use-gpu/core';

import React, { Gather, useOne } from '@use-gpu/live';
import { vec3 } from 'gl-matrix';
import { seq } from '@use-gpu/core';

import {
  Pass, LinearRGB,
  GeometryData, PBRMaterial, ImageTexture,
  OrbitCamera,
  PointLight, AmbientLight,

  makeBoxGeometry,
} from '@use-gpu/workbench';
import {
  Animate
} from '@use-gpu/frame';
import {
  Cursor, OrbitControls,
} from '@use-gpu/interact';
import {
  Scene, Node, Instances,
} from '@use-gpu/scene';

import { InfoBox } from '../../ui/info-box';

const POSITION_KEYFRAMES = [
  {time:  0, value: [-3,  0, 0]},
  {time: 10, value: [ 0, -3, 0]},
  {time: 20, value: [ 3,  0, 0]},
  {time: 30, value: [ 0,  3, 0]},
  {time: 40, value: [-3,  0, 0]},
];

const ROTATION_KEYFRAMES = [
  {time:  0, value: [0,   0, 0]},
  {time:  6, value: [0, 360, 0]},
  {time:  8, value: [0, 360, 0]},
  {time:  8, value: [0,   0, 0]},
  {time: 14, value: [360, 0, 0]},
  {time: 16, value: [360, 0, 0]},
];

export const SceneInstancesPage: LC = () => {
  const geometry = useOne(() => makeBoxGeometry({ width: 2 }));

  const rotations = seq(20).map(() => [Math.random()*360, Math.random()*360, Math.random()*360]);
  const colors = seq(20).map(() => [Math.random()*Math.random(), Math.random(), Math.random()]);
  const scale = [0.2, 0.2, 0.2];

  return (<>
    <InfoBox>Colored and transformed &lt;Instances&gt; of the same single mesh</InfoBox>
    <Gather
      children={[
        <GeometryData {...geometry} />,
        <ImageTexture url="/textures/test.png" />,
      ]}
      then={([
        mesh,
        texture,
      ]: [
        GPUGeometry,
        TextureSource,
      ]) => (
        <LinearRGB tonemap="aces">
          <Cursor cursor='move' />
          <Camera>
            <Pass lights>
              <AmbientLight intensity={0.2} />
              <PointLight position={[-2.5, 3, 2, 1]} intensity={32} />

              <Scene>
                <PBRMaterial
                  albedoMap={texture}
                >
                  <Instances
                    mesh={mesh}
                    shaded
                    render={(Instance) => (<>

                      <Animate prop="rotation" keyframes={ROTATION_KEYFRAMES} loop ease="cosine">
                        <Node>
                          {seq(20).map(i => (
                            <Animate prop="position" keyframes={POSITION_KEYFRAMES} loop delay={-i * 2} ease="linear">
                              <Instance
                                rotation={rotations[i]}
                                scale={scale}
                                color={colors[i]}
                              />
                            </Animate>
                          ))}
                        </Node>
                      </Animate>

                      <Node rotation={[90, 90, 0]} scale={[0.7, 0.7, 0.7]}>
                        <Animate prop="rotation" keyframes={ROTATION_KEYFRAMES} loop ease="cosine" speed={-1}>
                          <Node>
                            {seq(20).map(i => (
                              <Animate prop="position" keyframes={POSITION_KEYFRAMES} loop delay={-i * 2} ease="linear">
                                <Instance
                                  rotation={rotations[i]}
                                  scale={scale}
                                  color={colors[i]}
                                />
                              </Animate>
                            ))}
                          </Node>
                        </Animate>
                      </Node>

                    </>)}
                  />
                </PBRMaterial>

              </Scene>
            </Pass>
          </Camera>
        </LinearRGB>
      )}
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
