import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { VectorLikes } from '@use-gpu/core';

import React from '@use-gpu/live';
import { seq } from '@use-gpu/core';
import { quat, vec2, mat4 } from 'gl-matrix';

import {
  Pass, LinearRGB,
  FlatCamera, Animate,
  EaseTypes,
  AmbientLight, PointLight, PBRMaterial,
} from '@use-gpu/workbench';
import {
  Cursor, PanControls,
} from '@use-gpu/interact';
import {
  Plot, Face, Line, Label, Point, Transform,
} from '@use-gpu/plot';

import { InfoBox } from '../../ui/info-box';

const WIDTH = 400;

const animationLinear = [
  {
    time: 0,
    value: [0, 0],
  },
  {
    time: 10,
    value: [WIDTH, 0],
  },
];

const animationBezierEase = [
  {
    time: 0,
    value: [0, 0],
    bezier: [.25, 0, .125, 1],
  },
  {
    time: 10,
    value: [WIDTH, 0],
  },
];

const animationSpline = [
  {
    time: 0,
    value: [0, 0],
    bezier: [0.5, 0, 0.5, 1],
    knots: [[WIDTH / 2, -100], [WIDTH * 5/6, 150]],
  },
  {
    time: 10,
    value: [WIDTH, 0],
  },
];

const animationQuat = [
  {time: 0, value: quat.fromValues(1, 0, 0, 0) },
  {time: 5, value: quat.fromValues(0.707, 0, 0.707, 0) },
  {time: 10, value: quat.fromValues(-0.707, -0.707, 0, 0) },
  {time: 15, value: quat.fromValues(1, 0, 0, 0) },
];

const animationMat4 = [
  {
    time: 0,
    value: mat4.fromValues(
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ),
  },
  {
    time: 5,
    value: mat4.fromValues(
      2, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      1.5, 0, 0, 1,
    ),
  },
  {
    time: 10,
    value: mat4.fromValues(
      0, 2, 0, 0,
     -1, 0, 0, 0,
      0, 0, 2, 0,
     -3, 0, 0, 1,
    ),
  },
  {
    time: 15,
    value: mat4.fromValues(
      0,.7, 1, 0,
    -.5,.7, 0, 0,
     -1, 0, 0, 0,
      3, 0, 0, 1,
    ),
  },
  {
    time: 20,
    value: mat4.fromValues(
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ),
  },
];

const [a, b] = animationSpline;
const spline = EaseTypes.number.spline(a.value, b.value, a.knots);

const splinePath = seq(65).map(i => {
  const v = vec2.create();
  spline(v, i / 64);
  return v;
});

const POSITIONS: VectorLikes[][] = [
  [[[1, 0, 0], [0, 1, 0], [0, 0, 1]]],
  [[[-1, 0, 0], [0, 1, 0], [0, 0, 1]]],
  [[[1, 0, 0], [0, -1, 0], [0, 0, 1]]],
  [[[-1, 0, 0], [0, -1, 0], [0, 0, 1]]],
  [[[1, 0, 0], [0, 1, 0], [0, 0, -1]]],
  [[[-1, 0, 0], [0, 1, 0], [0, 0, -1]]],
  [[[1, 0, 0], [0, -1, 0], [0, 0, -1]]],
  [[[-1, 0, 0], [0, -1, 0], [0, 0, -1]]],
];

export const InteractAnimatePage: LC = () => {
  return (<>
    <InfoBox>Animate properties using &lt;Animate&gt;.</InfoBox>

    <LinearRGB tonemap="aces">
      <Cursor cursor='move' />
      <Camera>
        <Pass lights>
          <AmbientLight intensity={0.1} />
          <PointLight position={[-150, 600, 38, 1]} color={[1, .5, .5, 1]} intensity={60*60*32} />
          <PointLight position={[100, -15, 20, 1]} color={[.5, .75, 1, 1]} intensity={60*60*32} />

          <Plot>

            <Transform position={[100, 100]}>
              <Label position={[WIDTH + 25, 0]} placement={'left'} label="Linear" color={[1, 1, 1]} />
              <Line positions={[[0, 0], [WIDTH, 0]]} width={10} color={[0.5, 0.5, 0.5]} />
              <Animate prop="position" keyframes={animationLinear} ease="linear" loop>
                <Point size={30} color={[1, 1, 1]} />
              </Animate>
            </Transform>

            <Transform position={[100, 200]}>
              <Label position={[WIDTH + 25, 0]} placement={'left'} label="Cosine" color={[1, 1, 1]} />
              <Line positions={[[0, 0], [WIDTH, 0]]} width={10} color={[0.5, 0.5, 0.5]} />
              <Animate prop="position" keyframes={animationLinear} ease="cosine" loop>
                <Point size={30} color={[1, 1, 1]} />
              </Animate>
            </Transform>

            <Transform position={[100, 300]}>
              <Label position={[WIDTH + 25, 0]} placement={'left'} label="Bezier Ease" color={[1, 1, 1]} />
              <Line positions={[[0, 0], [WIDTH, 0]]} width={10} color={[0.5, 0.5, 0.5]} />
              <Animate prop="position" keyframes={animationBezierEase} ease="bezier" loop>
                <Point size={30} color={[1, 1, 1]} />
              </Animate>
            </Transform>

            <Transform position={[100, 400]}>
              <Label position={[WIDTH + 25, 0]} placement={'left'} label="Mirror" color={[1, 1, 1]} />
              <Line positions={[[0, 0], [WIDTH, 0]]} width={10} color={[0.5, 0.5, 0.5]} />
              <Animate prop="position" keyframes={animationLinear} ease="linear" loop mirror>
                <Point size={30} color={[1, 1, 1]} />
              </Animate>
            </Transform>

            <Transform position={[100, 500]}>
              <Label position={[WIDTH + 25, 0]} placement={'left'} label="Spline" color={[1, 1, 1]} />
              <Line positions={splinePath} width={10} color={[0.5, 0.5, 0.5]} />
              <Animate prop="position" keyframes={animationSpline} ease="bezier" loop mirror>
                <Point size={30} color={[1, 1, 1]} />
              </Animate>
            </Transform>

            <Transform position={[100, 600]}>
              <Label position={[WIDTH + 25, 0]} placement={'left'} label="Quaternion" color={[1, 1, 1]} />

              <Transform position={[WIDTH / 2, 0, 0]}>
                <Animate prop="quaternion" type="quat" keyframes={animationQuat} ease="cosine" loop>
                  <Transform scale={[50, 50, 50]}>
                    <PBRMaterial>
                      <Face positions={POSITIONS} color={[0.9, 0.8, 0.7]} flat shaded side="both" />
                    </PBRMaterial>
                  </Transform>
                </Animate>
              </Transform>
            </Transform>

            <Transform position={[100, 700]}>
              <Label position={[WIDTH + 25, 0]} placement={'left'} label="Matrix" color={[1, 1, 1]} />

              <Transform position={[WIDTH / 2, 0, 0]}>
                <Animate prop="matrix" type="mat4" keyframes={animationMat4} ease="cosine" loop>
                  <Transform scale={[50, 50, 50]}>
                    <PBRMaterial>
                      <Face positions={POSITIONS} color={[0.8, 0.6, 0.7]} flat shaded side="both" />
                    </PBRMaterial>
                  </Transform>
                </Animate>
              </Transform>
            </Transform>
          </Plot>
        </Pass>
      </Camera>
    </LinearRGB>

  </>);
};

const Camera = ({children}: PropsWithChildren<object>) => {
  return (
    <PanControls>{
      (x, y, zoom) =>
        <FlatCamera x={x} y={y} zoom={zoom}>
          {children}
        </FlatCamera>
    }</PanControls>
  );
};
