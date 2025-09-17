import type { LC, PropsWithChildren } from '@use-gpu/live';

import React from '@use-gpu/live';

import {
  Pass,
  OrbitCamera,
  LinearRGB,
} from '@use-gpu/workbench';
import {
  Cursor,
  OrbitControls,
} from '@use-gpu/interact';
import {
  Transform,
} from '@use-gpu/plot';
import {
  MVTiles, MVTStyles, MapboxProvider, MapTileProvider,
  distanceLODStrategy,
} from '@use-gpu/map';
import { parseColor } from '@use-gpu/parse';

import { InfoBox } from '../../ui/info-box';

import { vec3 } from 'gl-matrix';

const USE_MAPBOX = false;

const lodStrategy = distanceLODStrategy({
  minLevel: 0,
  maxLevel: 4,
  tile: 512,
  detail: 1,
});

export const styleSheet = {
  water: {
    face: {
      stroke: parseColor('#a0a7ff'),
      fill: parseColor('#30407f'),
      width: 3,
      depth: 0,
      zBias: 3,
    }
  },
  admin: {
    line: {
      color: parseColor('#8087ff'),
      width: 2,
      depth: 0,
      zBias: 2,
    },
  },
  road: {
    line: {
      color: parseColor('#50579f'),
      width: 2,
      depth: 0,
      zBias: 2,
    },
  },
  background: {
    face: {
      fill: parseColor('#0a0a10'),
      zBias: -300,
    }
  },

  country: {
    font: {
      color: parseColor('#008fff'),
    },
    point: {
      color: parseColor('#008fff'),
      size: 3,
      depth: 0,
    },
  },
  disputed_country: {
    font: {
      color: parseColor('#ff0000'),
    },
    point: {
      color: parseColor('#ff0000'),
      size: 3,
      depth: 0,
    },
  },
  state: {
    font: {
      color: parseColor('#008fff'),
    },
    point: {
      color: parseColor('#008fff'),
      size: 3,
      depth: 0,
    },
  },
  continent: {
    font: {
      color: parseColor('#ff8fff'),
    },
    point: {
      color: parseColor('#ff8fff'),
      size: 3,
      depth: 0,
    },
  },
  settlement: {
    font: {
      color: parseColor('#ff008f'),
    },
    point: {
      color: parseColor('#ff008f'),
      size: 3,
      depth: 0,
    },
  },
  ocean: {
    font: {
      color: parseColor('#ff8fff'),
    },
    point: {
      color: parseColor('#ff8fff'),
      size: 3,
      depth: 0,
    },
  },
  sea: {
    font: {
      color: parseColor('#ff8f00'),
    },
    point: {
      color: parseColor('#ff8f00'),
      size: 3,
      depth: 0,
    },
  },
};

// @ts-ignore
const isDevelopment = process.env.NODE_ENV === 'development';

// @ts-ignore
const accessToken = process.env.MAPBOX_TOKEN;

export const MapWebMercatorPage: LC = () => {

  const base = isDevelopment ? '/' : '/demo/';
  const url = base + "tiles/{zoom}-{x}-{y}.mvt";

  return (<>
    <InfoBox>Render MVT vector tiles in a Web Mercator projection using the map package.</InfoBox>
    <Cursor cursor='move' />
    <LinearRGB>
      <Camera>
        <Pass>

              <Transform rotation={[-90, 0, 0]}>
                <MVTStyles styles={styleSheet}>
                  {USE_MAPBOX ? (
                    <MapboxProvider accessToken={accessToken}>
                      <MVTiles strategy={lodStrategy} flipY debug />
                    </MapboxProvider>
                  ) : (
                    <MapTileProvider url={url}>
                      <MVTiles strategy={lodStrategy} flipY debug />
                    </MapTileProvider>
                  )}
                </MVTStyles>
              </Transform>

        </Pass>
      </Camera>
    </LinearRGB>
  </>);
};

const Camera = ({children}: PropsWithChildren<object>) => (
  <OrbitControls
    radius={2}
    bearing={0.5}
    pitch={0.6}
    render={(radius: number, phi: number, theta: number, target: vec3) =>
      <OrbitCamera
        radius={radius}
        phi={phi}
        theta={theta}
        target={target}
      >
        {children}
      </OrbitCamera>
    }
  />
);
