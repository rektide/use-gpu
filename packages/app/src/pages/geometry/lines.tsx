import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { GPUAttributes } from '@use-gpu/core';

import React from '@use-gpu/live';
import { vec3 } from 'gl-matrix';

import {
  Pass,
  Data, getLineSegments, getArrowSegments,
  OrbitCamera, SDFFontProvider,
  LineLayer, ArrowLayer, LabelLayer,
} from '@use-gpu/workbench';
import {
  Cursor, OrbitControls,
} from '@use-gpu/interact';
import {
  Transform,
} from '@use-gpu/plot';

import { lineData, zigzagData, arrowData } from './line-data';

import { InfoBox } from '../../ui/info-box';
import { DollyControls } from '../../ui/dolly-controls';

// Line data fields

const lineSchema = {
  // Use data[n].path as position
  positions: {format: 'array<vec3<f32>>', prop: 'path'},
  // Use data[n].color as color
  colors: {format: 'vec4<f32>', prop: 'color'},
  // Use data[n].width as width
  widths: {format: 'f32', prop: 'width'},
};

const labelSchema = {
  // Use data[n].position as position
  positions: {format: 'array<vec3<f32>>', prop: 'positions'},
  depths: {format: 'array<f32>', prop: 'depths'},
  // Note: label strings are not passed as GPU data, but separately as `labelData`
};

const labelData = [{
  positions: [
    [-2, 0, -2],
    [-2, 0, 0],
    [-2, 0, 2],
  ],
  depths: [0, 0.5, 1],
}];

const labels = [
  'Screen-space sizing',
  'In-between sizing',
  'Perspective sizing',
];

const isLineLoop  = (i: number) => lineData[i].loop;
const isArrowLoop  = (i: number) => arrowData[i].loop;

const isStart = (i: number) => arrowData[i].start;
const isEnd   = (i: number) => arrowData[i].end;

export const GeometryLinesPage: LC = () => {
  const root = document.querySelector('#use-gpu .canvas');

  return (<>
    <InfoBox>Drive &lt;LineLayer&gt; and &lt;ArrowLayer&gt; directly using &lt;Data&gt;, skipping the plot API entirely.</InfoBox>
    <DollyControls container={root}>{
      ({dolly}) => (
        <Camera dolly={dolly}>
          <Cursor cursor='move' />
          <Pass>
            <SDFFontProvider>
          
              <Data
                schema={labelSchema}
                data={labelData}
              >{
                (props: GPUAttributes) => (<>
                  <LabelLayer
                    {...props}
                    color={[1, 1, 1, 1]}
                    labels={labels}
                    size={32}
                  />
                </>)
              }</Data>
        
              <Data
                schema={lineSchema}
                data={lineData}
                loop={isLineLoop}
                segments={getLineSegments}
              >{
                (props: GPUAttributes) => (<>
                  <Transform position={[0, 0, -2]}>
                    <LineLayer {...props} depth={0.0} />
                  </Transform>
                  <LineLayer {...props} depth={0.5} />
                  <Transform position={[0, 0, 2]}>
                    <LineLayer {...props} depth={1.0} />
                  </Transform>
                </>)
              }</Data>

              <Data
                schema={lineSchema}
                data={zigzagData}
                segments={getLineSegments}
              >{
                (props: GPUAttributes) => (<>
                  <Transform position={[0, 0, -2]}>
                    <LineLayer {...props} depth={0.0} />
                  </Transform>
                  <LineLayer {...props} depth={0.5} />
                  <Transform position={[0, 0, 2]}>
                    <LineLayer {...props} depth={1.0} />
                  </Transform>
                </>)
              }</Data>

              <Data
                schema={lineSchema}
                data={arrowData}
                loop={isArrowLoop}
                start={isStart}
                end={isEnd}
                segments={getArrowSegments}
              >{
                (props: GPUAttributes) => (<>
                  <Transform position={[0, 0, -2]}>
                    <ArrowLayer
                      {...props}
                      depth={0.0}
                      sides={4}
                      join='tangent'
                    />
                  </Transform>
                  <ArrowLayer
                    {...props}
                    depth={0.5}
                    sides={4}
                    join='tangent'
                  />
                  <Transform position={[0, 0, 2]}>
                    <ArrowLayer
                      {...props}
                      depth={1.0}
                      sides={4}
                      join='tangent'
                    />
                  </Transform>
                </>)
              }</Data>
            </SDFFontProvider>
          </Pass>
        </Camera>
      )
    }
    </DollyControls>
  </>);
};

const Camera = ({dolly, children}: PropsWithChildren<{dolly: number}>) => (
  <OrbitControls
    radius={3}
    bearing={0.5}
    pitch={0.3}
    render={(radius: number, phi: number, theta: number, target: vec3) =>
      <OrbitCamera
        fov={70 * Math.PI / 180}
        radius={radius}
        phi={phi}
        theta={theta}
        target={target}
        dolly={dolly}
        scale={2160}
      >
        {children}
      </OrbitCamera>
    }
  />
);
