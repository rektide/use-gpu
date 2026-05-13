import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { GPUGeometry } from '@use-gpu/core';

import React, { Gather, useOne, useState } from '@use-gpu/live';
import { seq } from '@use-gpu/core';
import { saveAs } from 'file-saver';
import { vec3 } from 'gl-matrix';

import {
  Loop, LinearRGB,
  Pass, OrbitCamera,
  GeometryData,
  PointLight, AmbientLight,
  PBRMaterial,
  Screenshot,
  makeSphereGeometry,
} from '@use-gpu/workbench';
import {
  Cursor, OrbitControls,
} from '@use-gpu/interact';
import {
  Instances,
} from '@use-gpu/scene';

import { InfoBox } from '../../ui/info-box';
import { ScreenshotControls } from '../../ui/screenshot-controls';

// Simple raw test scene of spheres

const randS = () => Math.random() * 2 - 1;

const spherePositions = (
  seq(16).map(() => [
    randS() * 3,
    randS() * 3,
    randS() * 3,
    1,
  ])
);

export const RTTScreenshotPage: LC = () => {
  const geometry = useOne(() => makeSphereGeometry({ width: 2, uvw: true }));

  const [screenshotting, setScreenshotting] = useState(false);

  const root = document.querySelector('#use-gpu .canvas');

  return (<>
    <InfoBox>Read back a render target and save to an image.</InfoBox>
    <ScreenshotControls container={root} onSnap={() => setScreenshotting(true)} />
    <Gather
      children={[
        <GeometryData {...geometry} />,
      ]}
      then={([sphere]: [GPUGeometry]) => (<>
        <LinearRGB tonemap="aces">
          <Cursor cursor="move" />

          <Camera>
            <Loop converge={32}>
              <Pass lights ssao={0.5}>
                <AmbientLight intensity={0.2} />
                <PointLight position={[10, 10, 10]} color={[1, 1, 1, 1]} intensity={64} />
                <PointLight position={[-10, -5, 10]} color={[.0, .1, 1, 1]} intensity={64} />

                <PBRMaterial roughness={0.5} metalness={0}>
                  <Instances mesh={sphere} shaded>
                    {(Instance) =>
                      spherePositions.map((position) => (
                        <Instance position={position} />
                      ))
                    }
                  </Instances>
                </PBRMaterial>
              </Pass>
            </Loop>
          </Camera>
        </LinearRGB>

        {screenshotting ? <Screenshot once type="image/png" onBlob={(blob) => {
          saveAs(blob, 'screenshot.png');
          setScreenshotting(false);
        }} /> : null}

      </>)}
    />
  </>);
};

const Camera = ({children}: PropsWithChildren<object>) => (
  <OrbitControls
    radius={10}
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
