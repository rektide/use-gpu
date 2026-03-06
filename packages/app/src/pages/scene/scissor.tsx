import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { CPUGeometry, GPUGeometry } from '@use-gpu/core';

import React, { Gather } from '@use-gpu/live';
import { vec3 } from 'gl-matrix';

import {
  Pass, LinearRGB, LoadingSpinner, GeometryData,
  AmbientLight, OrbitCamera, Environment,
  PBRMaterial,
} from '@use-gpu/workbench';
import {
  Cursor,
  GizmoMatrix,
  OrbitControls,
} from '@use-gpu/interact';
import { GLTF, GLTFData, GLTFGeometry } from '@use-gpu/gltf';
import { ScissorPlane } from '@use-gpu/plot';
import { Mesh, Node } from '@use-gpu/scene';
import { useUpdateState } from '@use-gpu/state/live';

import { mat4 } from 'gl-matrix';

import { InfoBox } from '../../ui/info-box';

// @ts-ignore
const isDevelopment = process.env.NODE_ENV === 'development';
const base = isDevelopment ? '/' : '/demo/';

const INITIAL_STATE = [
  mat4.fromValues(
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
  -.8, 0, 0, 1,
  ),
  mat4.fromValues(
    0, 0, 1, 0,
    0, 1, 0, 0,
   -1, 0, 0, 0,
    0, 0,-2.8, 1,
  ),
];

export const SceneScissorPage: LC = () => {

  const model = base + 'gltf/Engine/Engine.glb';
  
  const outline = {
    color: [.05, .05, .05, 1],
  };
  
  const [matrices, updateMatrices] = useUpdateState(() => INITIAL_STATE.map(m => mat4.clone(m)));

  const mesh = (
    <Node position={[-2.5, -2, -1.5]}>
      <PBRMaterial metalness={0.5} roughness={0.2} albedo={[1, 1, 1, .5]}>
        <Gather
          children={
            <GLTFData url={model} fallback={<LoadingSpinner />}>{
              (gltf: GLTF) => <GLTFGeometry gltf={gltf} />
            }</GLTFData>
          }
          then={(geometries: CPUGeometry[]) => geometries.map(geometry => (
            <GeometryData {...geometry}>{
              (mesh: GPUGeometry) => (
                <Mesh mesh={mesh} side="both" shaded />
              )
            }</GeometryData>
          ))}
        />
      </PBRMaterial>
    </Node>
  );

  const view = (
    <LinearRGB tonemap="aces">
      <Cursor cursor='move' />
      <Camera>

        <Pass
          lights
          outline={outline}
          picking
        >
          <AmbientLight intensity={0.1} />
          <Environment preset="road" gain={2}>

            <ScissorPlane matrix={matrices[0]} normal={[1, 0, 0]} channel={0}>
              <ScissorPlane matrix={matrices[1]} normal={[1, 0, 0]} channel={1}>
                {mesh}
              </ScissorPlane>
            </ScissorPlane>

          </Environment>
        </Pass>
        
        <Pass overlay picking>
          {matrices.map((matrix, i) => 
            <GizmoMatrix
              key={i}
              axes
              move
              rotate
              value={matrix}
              onChange={m => updateMatrices({ [i]: m })}
            />
          )}
        </Pass>

      </Camera>
    </LinearRGB>
  );

  return (<>
    <InfoBox>Clip geometry using `&lt;ScissorPlane&gt;` or `&lt;ScissorBox&gt;`, rendered as a per-pixel SDF.</InfoBox>
    {view}
  </>);
};

const Camera = ({children}: PropsWithChildren<object>) => (
  <OrbitControls
    radius={6}
    bearing={1.45}
    pitch={0.3}
  >{
    (radius: number, phi: number, theta: number, target: vec3) =>
      <OrbitCamera
        radius={radius}
        phi={phi}
        theta={theta}
        target={target}
        near={0.1}
        far={1000000}
      >
        {children}
      </OrbitCamera>
  }</OrbitControls>
);
