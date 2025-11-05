import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { CPUGeometry, GPUGeometry } from '@use-gpu/core';

import React, { Gather } from '@use-gpu/live';
import { vec3 } from 'gl-matrix';

import {
  Pass, LinearRGB, LoadingSpinner, GeometryData,
  AmbientLight, OrbitCamera, Environment,
  EaseToTarget, PBRMaterial, FaceLayer,
} from '@use-gpu/workbench';
import {
  Cursor, OrbitControls,
} from '@use-gpu/interact';
import { Transform } from '@use-gpu/plot';
import { GLTF, GLTFData, GLTFGeometry } from '@use-gpu/gltf';

import { InfoBox } from '../../ui/info-box';

// @ts-ignore
const isDevelopment = process.env.NODE_ENV === 'development';
const base = isDevelopment ? '/' : '/demo/';

const oitOptions = {
};

export const SceneOITPage: LC = () => {

  const model = base + 'gltf/Engine/Engine.glb';

  const view = (
    <LinearRGB tonemap="aces">
      <Cursor cursor='move' />
      <Camera>

        <Pass
          lights
          oit
        >
          <AmbientLight intensity={0.05} />
          <Environment preset="pisa" gain={1}>

            <Transform position={[-2.5, -1, -1.5]}>
              <PBRMaterial metalness={1.0} roughness={0.2} albedo={[1, 1, 1, .25]}>
                <Gather
                  children={
                    <GLTFData url={model} fallback={<LoadingSpinner />}>{
                      (gltf: GLTF) => <GLTFGeometry gltf={gltf} />
                    }</GLTFData>
                  }
                  then={(geometries: CPUGeometry[]) => geometries.map(geometry => (
                    <GeometryData {...geometry}>{
                      (mesh: GPUGeometry) => (
                        <FaceLayer mesh={mesh} side="both" shaded mode="oit" />
                      )
                    }</GeometryData>
                  ))}
                />
              </PBRMaterial>
            </Transform>

          </Environment>
        </Pass>

      </Camera>
    </LinearRGB>
  );

  return (<>
    <InfoBox>Order-independent Transparency</InfoBox>
    {view}
  </>);
};

const Camera = ({children}: PropsWithChildren<object>) => {
  const view = <OrbitCamera near={0.1} far={1000}>{children}</OrbitCamera>;

  return (
    <OrbitControls
      radius={9}
      bearing={-1.8}
      pitch={0.6}
      render={(radius: number, phi: number, theta: number, target: vec3) => (
        <EaseToTarget
          values={{
            radius,
            phi,
            theta,
            target,
          }}
        >
          {view}
        </EaseToTarget>
      )}
    />
  );
};
