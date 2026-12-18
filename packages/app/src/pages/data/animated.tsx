import type { LC } from '@use-gpu/live';
import type { GPUAttributes } from '@use-gpu/core';

import React, { useMemo } from '@use-gpu/live';
import { Animate } from '@use-gpu/frame';
import { seq, τ } from '@use-gpu/math';
import { Plot, Cartesian, Grid } from '@use-gpu/plot';
import { Scene, Node, Mesh } from '@use-gpu/scene';
import {
    AmbientLight,
    AnimatedData,
    AnimatedGeometryData,
    FlatCamera,
    GeometryData,
    LinearRGB,
    LineLayer,
    Pass,
    PBRMaterial,
    PointLayer,
    PointLight,
    getLineSegments,
    makeBoxGeometry,
    makeSphereGeometry,
} from '@use-gpu/workbench';
import { quat, vec3 } from 'gl-matrix';

import { InfoBox } from '../../ui/info-box';
import { AnimatedDataControls } from '../../ui/animated-data-controls';

const randomPosition = () => [Math.random(), Math.random()];
const randomPositionSigned = () => [Math.random() * 2 - 1, Math.random() * 2 - 1];
const randomColor = () => {
  const v = vec3.fromValues(Math.random(), 0, Math.random());
  vec3.normalize(v, v);
  return [v[0], Math.min(1, v[0] + v[2]), v[2], 1];
};
const randomSize = () => 5 + Math.random() * 40;
const randomWidth = () => 2 + Math.random() * 5;

const pointSchema = {
  positions: {format: 'vec2<f32>', prop: 'position'},
  colors: {format: 'vec4<f32>', prop: 'color'},
  sizes: {format: 'f32', prop: 'size'},
};

const pointTransition = {
  positions: 'value',
  colors: 'opacity',
  sizes: 'zero',
} as const;

const lineSchema = {
  positions: {format: 'array<vec2<f32>>', prop: 'path'},
  colors: {format: 'vec4<f32>', prop: 'color'},
  widths: {format: 'f32', prop: 'width'},
};

const lineTransition = {
  positions: 'value',
  colors: 'opacity',
  widths: 'zero',
} as const;

const boxGeometry = makeBoxGeometry({
  width: 1,
});

const sphereGeometry = makeSphereGeometry({
  width: 1.414,
  detail: [16, 32],
});

const rotationKeyframes = [
  {time: 0, value: [0, 0, 0]},
  {time: 10, value: [0, 360, 0]},
];

const meshTransition = {
  positions: 'value',
  normals: 'value',
} as const;

export const DataAnimatedPage: LC = () => {
  return (<>
    <InfoBox>Animate data sets through GPU-driven transitions with D3-style enter/update/exit based on keys.</InfoBox>

    <LinearRGB tonemap="aces">
      <FlatCamera relative>

        <Pass lights>
          <AnimatedDataControls>{({ version }) => <AnimatedDataPlot version={version} />}</AnimatedDataControls>
        </Pass>

      </FlatCamera>
    </LinearRGB>
  </>);
};

type AnimatedDataProps = {
  version: number,
};

const AnimatedDataPlot: LC<AnimatedDataProps> = (props: AnimatedDataProps) => {
  const {version} = props;
  
  const geometryData = useMemo(() => version % 2 ? sphereGeometry : boxGeometry, [version]);

  const pointData = useMemo(
    () => seq(100).map(i => ({
      key: i,
      position: randomPosition(),
      color: randomColor(),
      size: randomSize(),
    })).filter(() => Math.random() > 0.25),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version]
  );

  const lineData = useMemo(
    () => seq(10).map(i => {
      const n = Math.floor(5 + Math.random() * 5);
      const [cx, cy] = randomPositionSigned();

      const path = seq(n).map(i => {
        const th = i / n * τ;
        const c = Math.cos(th);
        const s = Math.sin(th);
        const r = randomSize();
        return [cx * 100 + c * r, cy * 100 + s * r];
      });

      const loop = !!(i % 2);

      return {
        key: i,
        path,
        color: randomColor(),
        width: randomWidth(),
        loop,
      };
    }).filter(() => Math.random() > 0.25),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version]
  );

  const q = quat.fromValues(0.2, 0.9, 0, 0.5);
  quat.normalize(q, q);

  return (<>
    <AmbientLight intensity={0.1} />
    <PointLight position={[-15, 60, 3, 1]} color={[1, .5, .5, 1]} intensity={60*60} />
    <PointLight position={[60, -9, 12, 1]} color={[.5, .75, 1, 1]} intensity={60*60} />

    <Scene>
      <Node rotation={[30, 30, 0]} scale={.3}>
        <Animate prop="rotation" keyframes={rotationKeyframes} ease="linear" loop>
          <Node>
            <AnimatedGeometryData
              {...geometryData}
              mapping="quads"
              transition={meshTransition}
              duration={.75}
            >{(mesh) =>
              <PBRMaterial>
                <Mesh mesh={mesh} shaded />
              </PBRMaterial>
            }</AnimatedGeometryData>
          </Node>
        </Animate>
      </Node>
    </Scene>

    <Plot>
      <Cartesian
        position={[-.8, 0]}
        range={[[0, 1], [0, 1]]}
        scale={.5}
      >
        <Grid zBias={-5} />
        <AnimatedData
          schema={pointSchema}
          data={pointData}
          transition={pointTransition}
          duration={.75}
        >{
          (props: GPUAttributes) => (<>
            <PointLayer {...props} mode="transparent" />
          </>)
        }</AnimatedData>
      </Cartesian>

      <Cartesian
        position={[.8, 0]}
        range={[[-150, 150], [-150, 150]]}
        scale={.5}
      >
        <Grid zBias={-5} />
        <AnimatedData
          schema={lineSchema}
          data={lineData}
          transition={lineTransition}
          segments={getLineSegments}
          loop={lineData.map(({loop}) => loop)}
          duration={.75}
        >{
          (props: GPUAttributes) => (<>
            <LineLayer {...props} mode="transparent" />
          </>)
        }</AnimatedData>
      </Cartesian>
    </Plot>
  </>);
}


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
