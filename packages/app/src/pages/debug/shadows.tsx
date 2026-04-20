import type { LC, PropsWithChildren } from '@use-gpu/live';

import React from '@use-gpu/live';

import {
  Pass, EnvPass,
  OrbitCamera,
  PointLayer,
  GeometryData, LinearRGB, PBRMaterial,
  DirectionalLight, PointLight, AmbientLight, SpotLight,
  makeBoxGeometry,
  useShader,
} from '@use-gpu/workbench';
import {
  Cursor, OrbitControls,
} from '@use-gpu/interact';
import {
  Plot, Face, Point, Line, Transform,
} from '@use-gpu/plot';
import { Instances } from '@use-gpu/scene';
import { proxy } from '@use-gpu/core';
import { wgsl, u32, f32 } from '@use-gpu/shader/wgsl';
import { mat4, vec3 } from 'gl-matrix';
import { seq } from '@use-gpu/core';

import { InfoBox } from '../../ui/info-box';
import { ShadowsControls } from '../../ui/shadows-controls';

import { decodeOctahedral, wrapOctahedral, decodeHemiOctahedral } from '@use-gpu/wgsl/codec/octahedral.wgsl';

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

const into1 = 
mat4.fromValues(0.013867504894733429, 0.006867016665637493, -0.003094922751188278, 0, -1.9676987816907854e-10, 0.011158902198076248, 0.006189844571053982, -0, 0.009245003573596478, -0.010300524532794952, 0.00464238366112113, 0, 0, 0, -0.44876375794410706, 1);

const into2 =
mat4.fromValues(0.5798905491828918, -0.3139441907405853, -0.7517752051353455, 0, -0.47609177231788635, -0.879395604133606, 1.715575059790808e-8, 0, -0.6611077785491943, 0.357914000749588, -0.6594194769859314, 0, 4.639059543609619, 20.231374740600586, 1.7806172370910645, 1);

const into3 = 
mat4.fromValues(-0.20649677515029907, 0.8687454462051392, -0.4501560628414154, -0, -2.3111572655665213e-9, 0.460071861743927, 0.8878816962242126, -0, -0.9784473180770874, -0.18334470689296722, 0.09500335156917572, -0, 1.9028581380844116, -8.908393859863281, -29.1722412109375, 1);

const matrix1 = mat4.create();
mat4.invert(matrix1, into1);

const matrix2 = mat4.create();
mat4.invert(matrix2, into2);

const matrix3 = mat4.create();
mat4.invert(matrix3, into3);

const depthMapColor = wgsl`
@link fn getDepth(xy: vec2<u32>, i: u32, l: u32) -> f32;

@export fn getColor(i: u32) -> vec4<f32> {
  let x = i % ${u32(SHADOW_MAP_SIZE)};
  let y = i / ${u32(SHADOW_MAP_SIZE)};

  let xy = vec2<u32>(x, y);
  let uv = (vec2<f32>(xy) + .5) / ${f32(SHADOW_MAP_SIZE)};
  let depth = getDepth(xy, 0u, 0u);

  return vec4<f32>(
    mix(
      select(vec3<f32>(0.0, 0.5, 1.0), vec3<f32>(1.0, 0.0, 0.0), depth < 0 || depth > 1),
      vec3<f32>(1.0),
      depth,
    ), 1.0
  );
};
`;

const depthMapOrthoPoints = wgsl`
@link fn getMatrix() -> mat4x4<f32>;
@link fn getDepth(xy: vec2<u32>, i: u32, l: u32) -> f32;

@export fn getPosition(i: u32) -> vec4<f32> {
  let x = i % ${u32(SHADOW_MAP_SIZE)};
  let y = i / ${u32(SHADOW_MAP_SIZE)};

  let xy = vec2<u32>(x, y);
  let uv = (vec2<f32>(xy) + .5) / ${f32(SHADOW_MAP_SIZE)};
  let depth = getDepth(xy, 0u, 0u);

  // Reverse Z = View space (ortho)
  // 1 - depth = -pos.z
  let linearZ = depth - 1.0;

  // Flip Y
  let clip = vec4<f32>(vec2<f32>(uv.x, 1.0 - uv.y) * 2.0 - 1.0, linearZ, 1.0);
  let world = getMatrix() * clip;

  return world;
};
`;

const depthMapOmniPoints = wgsl`
@link fn getCenter() -> vec4<f32>;
@link fn getDepth(xy: vec2<u32>, i: u32, l: u32) -> f32;

@link fn wrapOctahedral(o: vec2<f32>) -> vec2<f32>;
@link fn decodeOctahedral(o: vec2<f32>) -> vec3<f32>;

const far = 120.0;
const near = 0.1;

@export fn getPosition(i: u32) -> vec4<f32> {
  let x = i % ${u32(SHADOW_MAP_SIZE)};
  let y = i / ${u32(SHADOW_MAP_SIZE)};

  let xy = vec2<u32>(x, y);
  let uv = (vec2<f32>(xy) + .5) / ${f32(SHADOW_MAP_SIZE)};
  let depth = getDepth(xy, 0u, 0u);

  // Reverse Z = View space (perspective)
  let nf = 1.0 / (near - far);
  let dx = far * nf + 1.0;
  let dy = -far * near * nf;
  let linearZ = dy / (depth - dx);

  let scale = ${f32(SHADOW_MAP_SIZE)} / (${f32(SHADOW_MAP_SIZE)} - ${f32(Math.max(1, SHADOW_MAP_POINT.blur))} * 2.0);
  let uvm = wrapOctahedral((uv * 2.0 - 1.0) * scale);
  let xyz = decodeOctahedral(uvm).yzx;

  let object = xyz * linearZ;
  let world4 = vec4<f32>(getCenter().xyz + object, 1.0);

  return world4;
};
`;

const depthMapHemiPoints = wgsl`
@link fn getMatrix() -> mat4x4<f32>;
@link fn getDepth(xy: vec2<u32>, i: u32, l: u32) -> f32;

@link fn decodeHemiOctahedral(o: vec2<f32>) -> vec3<f32>;

const far = 100.0;
const near = 0.1;

@export fn getPosition(i: u32) -> vec4<f32> {
  let x = i % ${u32(SHADOW_MAP_SIZE)};
  let y = i / ${u32(SHADOW_MAP_SIZE)};

  let xy = vec2<u32>(x, y);
  let uv = (vec2<f32>(xy) + .5) / ${f32(SHADOW_MAP_SIZE)};
  let depth = getDepth(xy, 0u, 0u);

  // Reverse Z = View space (perspective)
  let nf = 1.0 / (near - far);
  let dx = far * nf + 1.0;
  let dy = -far * near * nf;
  let linearZ = dy / (depth - dx);

  let uvm = (uv * 2.0 - 1.0);
  let xyz = decodeHemiOctahedral(uvm).yzx;

  let object = xyz * linearZ;
  let world4 = getMatrix() * vec4<f32>(object, 1.0);

  return world4;
};
`;

const depthMapSpotPoints = wgsl`
@link fn getMatrix() -> mat4x4<f32>;
@link fn getDepth(xy: vec2<u32>, i: u32, l: u32) -> f32;

const far = 80.0;
const near = 0.1;

const fov = 60.0;

@export fn getPosition(i: u32) -> vec4<f32> {
  let x = i % ${u32(SHADOW_MAP_SIZE)};
  let y = i / ${u32(SHADOW_MAP_SIZE)};

  let xy = vec2<u32>(x, y);
  let uv = (vec2<f32>(xy) + .5) / ${f32(SHADOW_MAP_SIZE)};
  let depth = getDepth(xy, 0u, 0u);

  // Reverse Z = View space (perspective)
  let nf = 1.0 / (near - far);
  let dx = far * nf + 1.0;
  let dy = -far * near * nf;
  let linearZ = dy / (depth - dx);

  let uvm = (uv * 2.0 - 1.0) * tan(fov / 2.0 * 3.141592 / 180.0);
  let xyz = vec3<f32>(uvm.x, uvm.y, -1.0);

  let object = xyz * linearZ;
  let world4 = getMatrix() * vec4<f32>(object, 1.0);

  return world4;
};
`;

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
                  {light === 0 ? <PointLayer
                    color={[1, 1, 1]}
                    size={4}
                    depth={.85}                  
                    count={SHADOW_MAP_SIZE*SHADOW_MAP_SIZE}
                    zBias={1}
                    colors={useShader(depthMapColor, [
                      proxy(env.light!.sources.shadowMap!, {
                        variant: 'textureLoad',
                        sampler: null,
                      }),
                    ])}
                    positions={useShader(depthMapOrthoPoints, [
                      matrix1,
                      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                      proxy(env.light!.sources.shadowMap!,
                      {
                        variant: 'textureLoad',
                        sampler: null,
                      },
                    )])}
                  /> : null}
                  {light === 1 ? <PointLayer
                    color={[1, 1, 1]}
                    size={4}
                    depth={.85}
                    count={SHADOW_MAP_SIZE*SHADOW_MAP_SIZE}
                    zBias={1}
                    colors={useShader(depthMapColor, [
                      proxy(env.light!.sources.shadowMap!, {
                        variant: 'textureLoad',
                        sampler: null,
                      }),
                    ])}
                    positions={useShader(depthMapOmniPoints, [
                      lightData[1].position,
                      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                      proxy(env.light!.sources.shadowMap!, {
                        variant: 'textureLoad',
                        sampler: null,
                      }),
                      wrapOctahedral,
                      decodeOctahedral,
                    ])}
                  /> : null}
                  {light === 2 ? <PointLayer
                    color={[1, 1, 1]}
                    size={4}
                    depth={.85}
                    count={SHADOW_MAP_SIZE*SHADOW_MAP_SIZE}
                    zBias={1}
                    colors={useShader(depthMapColor, [
                      proxy(env.light!.sources.shadowMap!, {
                        variant: 'textureLoad',
                        sampler: null,
                      }),
                    ])}
                    positions={useShader(depthMapHemiPoints, [
                      matrix2,
                      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                      proxy(env.light!.sources.shadowMap!, {
                        variant: 'textureLoad',
                        sampler: null,
                      }),
                      decodeHemiOctahedral,
                    ])}
                  /> : null}
                  {light === 3 ? <PointLayer
                    color={[1, 1, 1]}
                    size={2}
                    depth={.85}
                    count={SHADOW_MAP_SIZE*SHADOW_MAP_SIZE}
                    zBias={1}
                    colors={useShader(depthMapColor, [
                      proxy(env.light!.sources.shadowMap!, {
                        variant: 'textureLoad',
                        sampler: null,
                      }),
                    ])}
                    positions={useShader(depthMapSpotPoints, [
                      matrix3,
                      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                      proxy(env.light!.sources.shadowMap!, {
                        variant: 'textureLoad',
                        sampler: null,
                      }),
                    ])}
                  /> : null}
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
    render={(radius: number, phi: number, theta: number, target: vec3) =>
      <OrbitCamera
        radius={radius}
        phi={phi}
        theta={theta}
        target={target}
      >
        {children}
      </OrbitCamera>
    }
  />
);
