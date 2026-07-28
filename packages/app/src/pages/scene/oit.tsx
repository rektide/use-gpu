import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { CPUGeometry, GPUGeometry } from '@use-gpu/core';

import React, { LiveElement, Gather } from '@use-gpu/live';
import { vec3 } from 'gl-matrix';

import {
  Pass, LinearRGB, LoadingSpinner, GeometryData,
  AmbientLight, OrbitCamera, Environment,
  FaceLayer,
  BasicMaterial, FresnelMaterialEffect, PBRMaterial,
  makePlaneGeometry,
} from '@use-gpu/workbench';
import {
  EaseToTarget,
} from '@use-gpu/frame';
import {
  Cursor, OrbitControls,
} from '@use-gpu/interact';
import { Transform } from '@use-gpu/plot';
import { GLTF, GLTFData, GLTFGeometry } from '@use-gpu/gltf';

import { InfoBox } from '../../ui/info-box';
import { OITControls } from '../../ui/oit-controls';

// @ts-ignore
const isDevelopment = process.env.NODE_ENV === 'development';
const base = isDevelopment ? '/' : '/demo/';

const planeGeometry = makePlaneGeometry({ width: 5, height: 10, axes: 'xz' });

//const oitOptions = {};

export const SceneOITPage: LC = () => {

  const model = base + 'gltf/Engine/Engine.glb';

  const view = ({fresnel}: {fresnel: boolean}) => {
    const withMaterial = (el: LiveElement) => (
      fresnel
      ?
        <BasicMaterial>
          <FresnelMaterialEffect>
            {el}
          </FresnelMaterialEffect>
        </BasicMaterial>
      :
        <PBRMaterial metalness={0.5} roughness={0.2} albedo={[1, 1, 1, .5]}>
          {el}
        </PBRMaterial>
    );

    return (
      <LinearRGB tonemap="aces">
        <Cursor cursor='move' />
        <Camera>

          <Pass
            lights
            oit
          >
            <AmbientLight intensity={0.1} />
            <Environment preset="road" gain={2}>

              <Transform position={[0, -1, 0]}>
                <PBRMaterial metalness={0.0} roughness={0.2} albedo={[.1, .1, .1, 1]}>
                  <GeometryData {...planeGeometry}>{
                    (mesh: GPUGeometry) => (
                      <FaceLayer mesh={mesh} side="both" shaded />
                    )
                  }</GeometryData>
                </PBRMaterial>
              </Transform>

              <Transform position={[-2.5, -1, -1.5]}>
                {withMaterial(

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

                )}
              </Transform>

            </Environment>
          </Pass>

        </Camera>
      </LinearRGB>
    )
  };

  return (<>
    <InfoBox>Draw transparency without z-fighting via weighted order-independent blending</InfoBox>
    <OITControls>{view}</OITControls>
  </>);
};

const Camera = ({children}: PropsWithChildren<object>) => {
  const view = <OrbitCamera near={0.1} far={1000}>{children}</OrbitCamera>;

  return (
    <OrbitControls
      radius={9}
      bearing={-1.8}
      pitch={0.6}
      render={(radius: number, bearing: number, pitch: number, target: vec3) => (
        <EaseToTarget
          values={{
            radius,
            bearing,
            pitch,
            target,
          }}
        >
          {view}
        </EaseToTarget>
      )}
    />
  );
};
