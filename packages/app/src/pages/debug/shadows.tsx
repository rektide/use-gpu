import type { LC, PropsWithChildren } from '@use-gpu/live';

import React from '@use-gpu/live';

import {
  Pass, EnvPass,
  OrbitCamera,
  PointLayer,
  GeometryData, LinearRGB,
  DirectionalLight, PointLight, AmbientLight, SpotLight,
  makeBoxGeometry,
  useShader, SHADOW_PAGE,
} from '@use-gpu/workbench';
import {
  Cursor, OrbitControls,
} from '@use-gpu/interact';
import {
  Plot, Face, Point, Line, Transform,
} from '@use-gpu/plot';
import { Instances } from '@use-gpu/scene';
import { proxy } from '@use-gpu/core';
import { vec3 } from 'gl-matrix';
import { seq } from '@use-gpu/core';

import { InfoBox } from '../../ui/info-box';
import { ShadowsControls } from '../../ui/shadows-controls';

import { debugShadowMapPosition } from '@use-gpu/wgsl/shadow/debug.wgsl';

// Generate a line voxel grid

const BASE_PLANE = [[
  [-100, -100], [-100, 100], [100, 100], [100, -100]
]];

const POINT_SIZE_ABS = 1+0.75;

const pointSet = seq(33).map(i => [Math.sin(i * .3), -16 + i]);

const boxGeometry = makeBoxGeometry({
  width: 5,
});

const SHADOW_MAP_SIZE = 512;

const SHADOW_MAP_DIRECTIONAL = {
  size: [SHADOW_MAP_SIZE, SHADOW_MAP_SIZE],
  span: [120, 120],
  depth: [0, 120],
  bias: [0, 1/32, 1/16],
  blur: 4,
};

const SHADOW_MAP_POINT = {
  size: [SHADOW_MAP_SIZE, SHADOW_MAP_SIZE],
  depth: [0.1, 120],
  bias: [0, 1/8192, 1/64],
  blur: 4,
};

const SHADOW_MAP_HEMI = {
  size: [SHADOW_MAP_SIZE, SHADOW_MAP_SIZE],
  depth: [0.1, 100],
  bias: [0, 1/8192, 1/64],
  blur: 4,
};

const SHADOW_MAP_SPOT = {
  size: [SHADOW_MAP_SIZE, SHADOW_MAP_SIZE],
  depth: [0.1, 80],
  bias: [0, 1/8192, 1/64],
  blur: 4,
};

const lightData = [
  {
    position: [-20, 40, 30, 1],
    color: [1, 1, 1, 1],
  },
  {
    position: [2, 7.5, 2.5, 1],
    color: [0.3, 0.8, 1.0, 1],
  },
  {
    position: [5, 20, -3, 1],
    direction: [-0.357, -1, 0.407, 1],
    color: [0.85, 0.65, 0.2, 1],
    fov: 120,
    feather: 5,
    cutoff: 0.001,
  },
  {
    position: [-5, 30, 3, 1],
    direction: [0.507, -1, -0.107, 1],
    color: [0.2, 0.85, 0.65, 1],
    fov: 60,
    feather: 5,
    cutoff: 0.001,
  },
];

const RED = [1, 0.4, 0.4];
const BLUE = [0.4, 0.7, 1];

export const DebugShadowsPage: LC = () => {

  return (<>
    <InfoBox>Testing flat and shaded lines/points with shadows while visualizing the shadow map.</InfoBox>
    <Cursor cursor="move" />
    <ShadowsControls>{
      ({light, showTexels}) => (
        <LinearRGB tonemap="reinhard" whitePoint={2}>
          <Camera>
            <Pass lights shadows
              subpasses={showTexels ? [<EnvPass then={(env) =>
                <Pass overlay merge>
                  <PointLayer
                    size={4}
                    depth={.85}
                    count={SHADOW_MAP_SIZE*SHADOW_MAP_SIZE}
                    zBias={1}
                    color={[0, .75, 1, 1]}
                    positions={
                      useShader(debugShadowMapPosition, [
                        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                        [...env.light!.shadows.values()][0],
                        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                        proxy(env.light!.sources.shadowMap!, {
                          variant: 'textureLoad',
                          sampler: null,
                        }),
                      ], {SHADOW_PAGE})
                    }
                  />
                </Pass>
              } />] : []}
            >

              {light === 0 ? <DirectionalLight {...lightData[0]} intensity={1}   shadowMap={SHADOW_MAP_DIRECTIONAL} debug /> : null}
              {light === 1 ? <PointLight       {...lightData[1]} intensity={600} shadowMap={SHADOW_MAP_POINT} debug /> : null}
              {light === 2 ? <SpotLight        {...lightData[2]} intensity={600} shadowMap={SHADOW_MAP_HEMI} debug /> : null}
              {light === 3 ? <SpotLight        {...lightData[3]} intensity={600} shadowMap={SHADOW_MAP_SPOT} debug /> : null}
              
              <AmbientLight intensity={0.001} />

              <Plot>

                <Transform rotation={[90, 0, 0]} position={[0, -5, 0]}>
                  <Face positions={BASE_PLANE} color={[0.5, 0.5, 0.5]} flat shaded side="both" />
                </Transform>
          

                <Transform position={[-1, 0, 0]} rotation={[90, 0, 0]}>
                  <Point color={RED} positions={pointSet} size={POINT_SIZE_ABS} depth={-1} shadow />
                </Transform>

                <Transform position={[1, 0, 0]} rotation={[90, 0, 0]}>
                  <Point color={RED} positions={pointSet} size={POINT_SIZE_ABS} depth={-1} shaded shadow />
                </Transform>


                <Transform position={[0, 0, -1]} rotation={[90, 0, 70]}>
                  <Line color={BLUE} positions={pointSet} width={POINT_SIZE_ABS / 2} depth={-1} shadow join="bevel" />
                </Transform>

                <Transform position={[0, 0, 1]} rotation={[90, 0, 70]}>
                  <Line color={BLUE} positions={pointSet} width={POINT_SIZE_ABS / 2} depth={-1} shaded shadow join="bevel" />
                </Transform>

              </Plot>
            
              <GeometryData {...boxGeometry}>{
                (mesh) => (
                  <Instances mesh={mesh} shaded>{
                    (Instance) => (<>
                      <Instance position={[20, -2.5, 25]} rotation={[0, 30, 0]} />
                      <Instance position={[-10, 0, 30]} rotation={[0, 20, 0]} scale={[1, 2, 1]} />
                      <Instance position={[15, -2.5, 15]} rotation={[0, 20, 0]} scale={[3.2, 1, 1.8]} />
                      <Instance position={[40, -1.25, -50]} rotation={[0, 20, 0]} scale={[3.2, 1.5, 2.8]} />
                      <Instance position={[-30, -2.5, 50]} rotation={[0, 40, 0]} scale={[1.2, 1, 3.8]} />
                      <Instance position={[-45, 0, 50]} rotation={[0, 70, 0]} scale={[1.5, 2, 1.8]} />
                      <Instance position={[0, -1.25, -60]} rotation={[0, 40, 0]} scale={[1.5, 1.5, 1.8]} />
                      <Instance position={[-84, 0, -84]} rotation={[0, 40, 0]} scale={[2.5, 2, 2.8]} />
                    </>)
                  }</Instances>
                )
              }</GeometryData>

            </Pass>
          </Camera>
        </LinearRGB>
      )
    }</ShadowsControls>
  </>);
}

const Camera = ({children}: PropsWithChildren<object>) => (
  <OrbitControls
    radius={64}
    bearing={0.35}
    pitch={0.7}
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
