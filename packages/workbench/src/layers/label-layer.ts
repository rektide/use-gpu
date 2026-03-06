import type { LiveComponent } from '@use-gpu/live';
import type { TypedArray, Lazy } from '@use-gpu/core';
import type { ShaderSource } from '@use-gpu/shader';
import type { SDFGlyphData } from '../text/types';

import { gather, use, memo, useMemo, useOne } from '@use-gpu/live';
import { useAggregator } from '../hooks/useAggregator';

import { TransformContextProps } from '../providers/transform-provider';
import { useSDFFontContext } from '../text/providers/sdf-font-provider';
import { GlyphSource } from '../text/glyph-source';
import { RawLabels, RawLabelsFlags, RAW_LABEL_SCHEMA } from '../primitives/raw-labels';

export type LabelLayerProps = RawLabelsFlags & {
  position?: number[] | TypedArray,
  placement?: number[] | TypedArray,
  offset?: number[] | TypedArray,
  size?: number,
  depth?: number,
  zBias?: number,
  color?: number[] | TypedArray,
  expand?: number,

  positions?: ShaderSource,
  placements?: ShaderSource,
  offsets?: ShaderSource,
  sizes?: ShaderSource,
  depths?: ShaderSource,
  zBiases?: ShaderSource,
  colors?: ShaderSource,
  expands?: ShaderSource,

  label?: string,
  labels?: string[] | Uint16Array,

  family?: string,
  weight?: string | number,
  style?: string,

  instance?: Lazy<number>,
  instances?: ShaderSource,
  transform?: TransformContextProps,

  flip?: boolean,
  monochrome?: boolean,

  detail?: number,
  count?: Lazy<number>,
};

/** Draws flat text labels. */
export const LabelLayer: LiveComponent<LabelLayerProps> = memo((props: LabelLayerProps) => {
  const {
    position,
    positions,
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

    // eslint-disable-next-line  @typescript-eslint/no-unused-vars
    count,
    mode = 'opaque',

    ...rest
  } = props;

  const strings = useOne(() => labels ?? (label != null ? [label] : []), labels ?? label);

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
      ([data] : SDFGlyphData[]) => {
        if (!data) return null;

        const {count, sdf} = data;
        if (count === 0) return null;

        const {getTexture} = useSDFFontContext();
        const texture = getTexture();
        
        const items = useMemo(() => [{
          count,
          attributes: data,
          archetype: 0,
        }], [data, count]);
        
        const aggregate = useAggregator(RAW_LABEL_SCHEMA, items);

        return use(RawLabels, {
          ...aggregate.sources,
          sdf,
          texture,

          instance,
          instances,
          transform,

          position,
          positions,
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
        });
      },
    )
  )
}, 'LabelLayer');

