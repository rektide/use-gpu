import type { LC } from '@use-gpu/live';
import type { GPUAttributes } from '@use-gpu/core';

import React, { useMemo } from '@use-gpu/live';
import { Cursor } from '@use-gpu/interact';
import { seq, τ } from '@use-gpu/math';
import { Plot, Cartesian, Grid } from '@use-gpu/plot';
import { AnimatedData, FlatCamera, LinearRGB, LineLayer, Pass, PointLayer, getLineSegments } from '@use-gpu/workbench';
import { vec3 } from 'gl-matrix';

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

export const DataAnimatedPage: LC = () => {
  return (<>
    <InfoBox>Animate data sets through GPU-driven transitions with D3-style enter/update/exit based on keys.</InfoBox>
    <Cursor cursor="move" />

    <LinearRGB tonemap="aces">
      <FlatCamera relative>

        <Pass>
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

  return (<>
    <Plot>
      <Cartesian
        position={[-.6, 0]}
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
        position={[.6, 0]}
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