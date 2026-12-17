import type { LC, PropsWithChildren } from '@use-gpu/live';

import React, { useMemo } from '@use-gpu/live';
import { Cursor } from '@use-gpu/interact';
import { seq } from '@use-gpu/math';
import { Plot, Cartesian, Grid } from '@use-gpu/plot';
import { AnimatedData, FlatCamera, LinearRGB, Pass, PointLayer } from '@use-gpu/workbench';
import { vec3 } from 'gl-matrix';

import { InfoBox } from '../../ui/info-box';
import { AnimatedDataControls } from '../../ui/animated-data-controls';

const randomPosition = () => [Math.random(), Math.random()];
const randomColor = () => {
  const v = vec3.fromValues(Math.random(), 0, Math.random());
  vec3.normalize(v, v);
  return [v[0], Math.min(1, v[0] + v[2]), v[2], 1];
};
const randomSize = () => 5 + Math.random() * 40;

const pointSchema = {
  positions: {format: 'vec2<f32>', prop: 'position'},
  colors: {format: 'vec4<f32>', prop: 'color'},
  sizes: {format: 'f32', prop: 'size'},
};

const pointTransition = {
  positions: 'value',
  colors: 'opacity',
  sizes: 'zero',
};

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
    () => seq(200).map(i => ({
      key: i,
      position: randomPosition(),
      color: randomColor(),
      size: randomSize(),
    })).filter(() => Math.random() > 0.25),
    [version]
  );

  return (<>
    <Plot>
      <Cartesian range={[[0, 1], [0, 1]]} scale={.5}>
        <Grid zBias={-5} />
        <AnimatedData duration={.75} schema={pointSchema} data={pointData} transition={pointTransition}>{
          (props: GPUAttributes) => (<>
            <PointLayer {...props} mode="transparent" />
          </>)
        }</AnimatedData>
      </Cartesian>
    </Plot>
  </>);
}