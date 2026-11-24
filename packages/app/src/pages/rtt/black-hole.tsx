import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { OffscreenRenderContext } from '@use-gpu/core';

import React, { Gather } from '@use-gpu/live';

import {
  Loop, Pass,
  CubeCamera, OrbitCamera,
  LinearRGB,
  RenderCubeTarget, RenderToTexture,
  useShader,
  useShaderRef,
} from '@use-gpu/workbench';
import {
  Queue, useTimeContext,
} from '@use-gpu/frame';
import {
  Cursor, OrbitControls,
} from '@use-gpu/interact';
import {
  Transform,
} from '@use-gpu/plot';
import { vec3 } from 'gl-matrix';

import { traceVolumeBH } from './black-hole/black-hole.wgsl';
import { SphereImpostor } from './black-hole/sphere-imposter';
import { Stars } from '../data/solar-system/bsc';

import { BHControls } from '../../ui/bh-controls';
import { InfoBox } from '../../ui/info-box';

const CUBE_SAMPLER: Partial<GPUSamplerDescriptor> = { minFilter: 'linear', magFilter: 'linear' };

export const RTTBlackHolePage: LC = () => {
  const scale = window.innerHeight * window.devicePixelRatio;

  return (<>
    <InfoBox>Render a black hole using a sphere imposter with a raymarching shader, sampling the background as a cubemap.</InfoBox>

    <Gather
      children={[
        <RenderCubeTarget width={2048} label="Cube Target" colorSpace="linear" mip={2} sampler={CUBE_SAMPLER} />
      ]}
      then={([
        renderCubeTarget,
      ]: [
        OffscreenRenderContext,
      ]) => (
        <LinearRGB tonemap="aces">
          <Cursor cursor='move' />

            <Queue nested>
              <RenderToTexture target={renderCubeTarget}>
                <CubeCamera position={[0, 0, 0]} near={0.1} far={2e5} scale={scale}>
                  <Pass>
                    <Stars />
                  </Pass>
                </CubeCamera>
              </RenderToTexture>
            </Queue>

            <Camera>
              <Pass>
                <Loop live>
                  <Transform rotation={[0, 0, 30]}>
                    <Stars />
                    <BHControls>{(options) => (
                      <BlackHoleView
                        {...options}
                        renderCubeTarget={renderCubeTarget}
                      />
                    )}</BHControls>
                  </Transform>
                </Loop>

              </Pass>
            </Camera>

        </LinearRGB>
      )}
    />
  </>);
}

type BlackHoleViewProps = {
  exposure: number,
  seed: number,
  red: number,
  green: number,
  blue: number,
  debug: boolean,
  renderCubeTarget: OffscreenRenderContext,
};

const BlackHoleView: LC<BlackHoleViewProps> = (props: BlackHoleViewProps) => {
  const {exposure, seed, red, green, blue, debug, renderCubeTarget} = props;

  const tc = useTimeContext();

  const e = useShaderRef(exposure);

  const r = useShaderRef(red);
  const g = useShaderRef(green);
  const b = useShaderRef(blue);

  const s = useShaderRef(seed);
  const t = useShaderRef((tc.elapsed / 400000) % 2);

  const boundTrace = useShader(traceVolumeBH, [e, s, t, r, g, b, renderCubeTarget.source]);

  return (
    <SphereImpostor
      radius={32}
      trace={boundTrace}
      debug={debug}
      emissive
      inside
    />
  );
};

const Camera = ({children}: PropsWithChildren<object>) => (
  <OrbitControls
    radius={8}
    bearing={0.5}
    pitch={0.0}
    minRadius={0.5}
    maxRadius={400}
    render={(radius: number, bearing: number, pitch: number, target: vec3) =>
      <OrbitCamera
        radius={radius}
        bearing={bearing}
        pitch={pitch}
        target={target}
        near={0.1}
        far={2e5}
      >
        {children}
      </OrbitCamera>
    }
  />
);
