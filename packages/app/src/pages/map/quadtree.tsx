import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { Tracks } from '@use-gpu/workbench';

import React from '@use-gpu/live';

import {
  Pass,
  OrbitCamera,
  Animate,
  LinearRGB,
} from '@use-gpu/workbench';
import {
  Cursor,
  OrbitControls,
} from '@use-gpu/interact';
import {
  Plot, Axis, Grid, Scale, Tick,
} from '@use-gpu/plot';
import {
  QuadTree
} from '@use-gpu/map';
import { parseColor } from '@use-gpu/parse';

import { InfoBox } from '../../ui/info-box';

import { vec3 } from 'gl-matrix';

// @ts-ignore
const isDevelopment = process.env.NODE_ENV === 'development';

// @ts-ignore
const accessToken = process.env.MAPBOX_TOKEN;

export const MapQuadTreePage: LC = () => {

  const base = isDevelopment ? '/' : '/demo/';
  const url = base + "tiles/{zoom}-{x}-{y}.mvt";

  return (<>
    <Cursor cursor='move' />
    <LinearRGB>
      <Camera>
        <Pass>
          <Plot>

            <QuadTree>
            </QuadTree>

          </Plot>
        </Pass>
      </Camera>
    </LinearRGB>
  </>);
};

const Camera = ({children}: PropsWithChildren<object>) => (
  <OrbitControls
    radius={5}
    bearing={0.5}
    pitch={0.3}
    render={(radius: number, phi: number, theta: number, target: vec3) =>
      <OrbitCamera
        radius={radius}
        phi={phi}
        theta={theta}
        target={target}
        scale={1440}
      >
        {children}
      </OrbitCamera>
    }
  />
);
