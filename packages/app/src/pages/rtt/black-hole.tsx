import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { GPUGeometry, OffscreenRenderContext } from '@use-gpu/core';
import type { Keyframe } from '@use-gpu/workbench';

import React, { Gather, useMemo } from '@use-gpu/live';
import { seq } from '@use-gpu/core';

import {
  Pass,
  CubeCamera, OrbitCamera,
  LinearRGB,
  Animate,
  PrefilteredEnvMap, Environment, DirectionalLight,
  GeometryData, PBRMaterial,
  RenderCubeTarget, RenderToTexture,
  makeSphereGeometry,
  makeBoxGeometry,
} from '@use-gpu/workbench';
import {
  Cursor, OrbitControls,
} from '@use-gpu/interact';
import {
  Transform,
} from '@use-gpu/plot';
import {
  Scene, Node, Mesh, Instances, InstanceProps,
} from '@use-gpu/scene';
import { vec3 } from 'gl-matrix';

import { Stars } from '../data/solar-system/bsc';

import { InfoBox } from '../../ui/info-box';

const τ = Math.PI * 2;

const sphereGeometry = makeSphereGeometry({ width: 2, uvw: true, detail: [8, 16] });

export const RTTBlackHolePage: LC = () => {

  return (<>
    <InfoBox>Render to a cube map with &lt;RenderCubeTarget&gt; and use it as an environment map for a &lt;PBRMaterial&gt;</InfoBox>

    <Gather
      children={[
        <GeometryData {...sphereGeometry} />,
        <RenderCubeTarget width={1024} label="Cube Target" colorSpace="linear" />
      ]}
      then={([
        sphereMesh,
        renderCubeTarget,
      ]: [
        GPUGeometry,
        OffscreenRenderContext,
      ]) => (
        <RTTCubeView
          sphereMesh={sphereMesh}
          renderCubeTarget={renderCubeTarget}
        />
      )}
    />
  </>);
}

type RTTCubeViewProps = {
  sphereMesh: GPUGeometry,
  renderCubeTarget: OffscreenRenderContext,
};

const RTTCubeView: LC<RTTCubeViewProps> = (props: RTTCubeViewProps) => {
  const {sphereMesh, boxMesh, renderCubeTarget} = props;

  const getRandomColor = (i: number) => randomColors[i % randomColors.length];
  const getRandomOffset = (i: number) => randomOffsets[i % randomOffsets.length];
  const getRandomRotation = (i: number) => randomRotations[i % randomRotations.length];

  const scene = useMemo(() => (
      <Transform rotation={[-90, 0, 0]}>
        <Stars />
      </Transform>
  ), [sphereMesh]);

  return (
    <LinearRGB>
      <Cursor cursor='move' />

        <RenderToTexture target={renderCubeTarget}>
          <CubeCamera position={[0, 0, 0]} far={1e6}>
            <Pass>
              {scene}
            </Pass>
          </CubeCamera>
        </RenderToTexture>

        <Camera>
          <Pass>
            {scene}

            <PrefilteredEnvMap live texture={renderCubeTarget.source}>{
              (cubeMap) =>
                <Environment map={cubeMap}>
                  <PBRMaterial roughness={0.25} metalness={1}>
                    <Node scale={3}>
                      <Mesh mesh={sphereMesh} shaded />
                    </Node>
                  </PBRMaterial>
                </Environment>
            }</PrefilteredEnvMap>

          </Pass>
        </Camera>
    </LinearRGB>
  );
};

const Camera = ({children}: PropsWithChildren<object>) => (
  <OrbitControls
    radius={20}
    bearing={0.5}
    pitch={0.6}
    render={(radius: number, phi: number, theta: number, target: vec3) =>
      <OrbitCamera
        radius={radius}
        phi={phi}
        theta={theta}
        target={target}
        far={1e6}
      >
        {children}
      </OrbitCamera>
    }
  />
);
