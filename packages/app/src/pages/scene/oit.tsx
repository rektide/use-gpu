import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { GPUGeometry, TextureSource } from '@use-gpu/core';

import React, { Gather, useCallback, useMemo } from '@use-gpu/live';
import { vec3 } from 'gl-matrix';
import { seq } from '@use-gpu/core';

import {
  Pass, LinearRGB, LoadingSpinner, GeometryData,
  AmbientLight, OrbitCamera, Environment,
  EaseToTarget, PBRMaterial, FaceLayer,
} from '@use-gpu/workbench';
import {
  Cursor, OrbitControls,
} from '@use-gpu/interact';
import { Transform } from '@use-gpu/plot';
import { GLTFData, GLTFGeometry, GLTFModel } from '@use-gpu/gltf';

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
          <Environment preset="pisa" gain={4}>

            <PBRMaterial metalness={1.0} roughness={0.2}>
              <Gather
                children={
                  <GLTFData url={model} fallback={<LoadingSpinner />}>{
                    (gltf: GLTF) => <GLTFGeometry gltf={gltf} />
                  }</GLTFData>
                }
                then={(geometries: CPUGeometry[]) => geometries.map(geometry => (
                  <GeometryData {...geometry}>{
                    (mesh: GPUGeometry) => (
                      <FaceLayer mesh={mesh} side="both" shaded />
                    )
                  }</GeometryData>
                ))}
              />
            </PBRMaterial>

          </Environment>
        </Pass>

      </Camera>
    </LinearRGB>
  );

  return (<>
    <InfoBox></InfoBox>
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
