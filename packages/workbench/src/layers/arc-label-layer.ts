import type { LiveComponent } from '@use-gpu/live';
import type { TypedArray, Lazy, UniformAttribute } from '@use-gpu/core';
import type { ShaderSource } from '@use-gpu/shader';
import type { SDFGlyphData } from '../text/types';

import { resolve, seq } from '@use-gpu/core';
import { gather, use, memo, useOne } from '@use-gpu/live';
import { useApplyTransform } from '../hooks/useApplyTransform';
import { useDataLength } from '../hooks/useDataBinding';
import { useRawSource } from '../hooks/useRawSource';
import { useSource } from '../hooks/useSource';
import { useScratchSource } from '../hooks/useScratchSource';
import { useShaderRef } from '../hooks/useShaderRef';
import { useShader } from '../hooks/useShader';

import { TransformContextProps } from '../providers/transform-provider';

import { Dispatch } from '../queue/dispatch';
//import { Readback } from '../primitives/readback';
import { PassReconciler } from '../reconcilers/index';
import { useSDFFontContext } from '../text/providers/sdf-font-provider';
import { GlyphSource } from '../text/glyph-source';

import { RawLabels, RawLabelsFlags } from '../primitives/raw-labels';

import { main as computeArcLength } from '@use-gpu/wgsl/instance/compute/arc-length.wgsl';
import { main as computeArcPrefixSum } from '@use-gpu/wgsl/instance/compute/arc-prefix-sum.wgsl';

const {quote} = PassReconciler;

const POSITIONS: UniformAttribute = { format: 'vec4<f32>', name: 'getPosition' };
const TRIMS: UniformAttribute = { format: 'vec2<u32>', name: 'getTrim' };
const READ_WRITE_SOURCE_VOLATILE = { readWrite: true, flags: GPUBufferUsage?.STORAGE | GPUBufferUsage?.COPY_SRC, volatile: true };

export type ArcLabelLayerProps = RawLabelsFlags & {
  position?: number[] | TypedArray,
  placement?: number[] | TypedArray,
  offset?: number,
  size?: number,
  depth?: number,
  zBias?: number,
  color?: number[] | TypedArray,
  expand?: number,
  trim?: TypedArray,

  positions?: ShaderSource,
  placements?: ShaderSource,
  offsets?: ShaderSource,
  sizes?: ShaderSource,
  depths?: ShaderSource,
  zBiases?: ShaderSource,
  colors?: ShaderSource,
  expands?: ShaderSource,
  trims?: ShaderSource,

  label?: string,
  labels?: string[] | Uint16Array,

  family?: string,
  weight?: string | number,
  style?: string,

  instance?: number,
  instances?: ShaderSource,
  transform?: TransformContextProps,

  flip?: boolean,
  monochrome?: boolean,

  detail?: number,
  count?: Lazy<number>,
};

/** Draws text labels on arcs. */
export const ArcLabelLayer: LiveComponent<ArcLabelLayerProps> = memo((props: ArcLabelLayerProps) => {
  const {
    placement,
    placements,
    offset,
    offsets,
    size,
    sizes,
    depth,
    depths,
    color,
    colors,
    expand,
    expands,

    label,
    labels,

    family,
    weight,
    style,

    instance,
    instances,
    transform,

    monochrome,
    detail,
    maxArc = 64,

    // eslint-disable-next-line  @typescript-eslint/no-unused-vars
    count,
    mode = 'opaque',

    ...rest
  } = props;
  
  const strings = useOne(() => labels ?? (label != null ? [label] : []), labels ?? label);

  const ps = useSource(POSITIONS, useShaderRef(props.position, props.positions));
  const ts = useSource(TRIMS, useShaderRef(props.trim, props.trims));

  const {positions} = useApplyTransform(ps, transform);

  const logMaxArc = Math.ceil(Math.log2(maxArc));

  return (
    gather(
      use(GlyphSource, {
        family,
        weight,
        style,
        strings,
        size: detail,
        monochrome,
      }),
      ([data] : [SDFGlyphData]) => {
        const {sdf} = data;

        if (data.indices.length === 0) return null;

        const {getTexture} = useSDFFontContext();
        const texture = getTexture();

        const indices = useRawSource(data.indices, 'u32');
        const rectangles = useRawSource(data.rectangles, 'vec4<f32>');
        const layouts = useRawSource(data.layouts, 'vec2<f32>');
        const uvs = useRawSource(data.uvs, 'vec4<f32>');

        const vertexCount = useDataLength(count, props.positions);
        const [arcLengths, allocateArcLengths] = useScratchSource('vec4<f32>', READ_WRITE_SOURCE_VOLATILE);        
        const onDispatch = () => {
          allocateArcLengths(resolve(vertexCount));
        };

        const makeOnPassDispatch = (count: number) => () => {
          stepCount.current = count;
        };

        const dispatchSize = useShaderRef(vertexCount);
        const stepCount = useShaderRef(0);

        const arcLengthShader = useShader(
          computeArcLength, [
            dispatchSize,
            positions,
            ts,
            arcLengths,
          ],
        );

        const arcPrefixSumShader = useShader(
          computeArcPrefixSum, [
            dispatchSize,
            stepCount,
            ts,
            arcLengths,
          ],
        );

        const dispatches = quote([
          use(Dispatch, {
            shader: arcLengthShader,
            size: vertexCount,
            group: [64],
            label: 'arcLength',
            onDispatch,
          }),
          ...seq(logMaxArc).map(step => 
            use(Dispatch, {
              shader: arcPrefixSumShader,
              size: vertexCount,
              group: [64],
              label: 'arcPrefixSum',
              onDispatch: makeOnPassDispatch(step),
            })
          ),
          /*
          use(Readback, {
            source: arcLengths,
            then: (data: any) => {
              const n = resolve(vertexCount);
              const out = [];
              const fmt = (x: number) => (x >= 0 ? ' ' : '') + x.toFixed(2);
              for (let i = 0; i < n; i++) {
                out.push(fmt(data[i]));
              }
              console.log('+>', n, out);
            },
          }),
          */
        ]);

        const render = (
          use(RawLabels, {
            indices,
            rectangles,
            layouts,
            uvs,
            sdf,
            texture,

            instance,
            instances,
            transform,

            placement,
            placements,
            offset,
            offsets,
            size,
            sizes,
            depth,
            depths,
            color,
            colors,
            expand,
            expands,

            mode,

            ...rest,
          })
        );
        
        return [
          dispatches,
          render,
        ];
      },
    )
  )
}, 'ArcLabelLayer');

