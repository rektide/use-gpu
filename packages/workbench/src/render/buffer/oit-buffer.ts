import type { LC } from '@use-gpu/live';
import type { OffscreenRenderContext } from '@use-gpu/core';
import type { OverscanOptions, PassBinding, OITOptions } from '../../pass/types';

import { use, gather, yeet, memo } from '@use-gpu/live';

import { RenderTarget } from '../render-target';

export type OITBufferProps = {
  oit?: OITOptions,
};

export const OIT_DEPTH_FORMAT = 'depth32float';
export const OIT_NORMAL_FORMAT = 'rg8uint';
export const OIT_MOTION_FORMATS = ['rg16float', 'r16float'];

export const OITBuffer: LC = memo((props: OITBufferProps) => {
  const {
    overscan: overscanProp,
  } = props;

  const overscan = overscanProp?.range || 0;

  const resolution = 1/2;
  const samples = 1;

  const depthStencil  = OIT_DEPTH_FORMAT;
  const normalFormat  = OIT_NORMAL_FORMAT;
  const motionFormats = OIT_MOTION_FORMATS;

  const targets = [
    use(RenderTarget, {
      label: 'OIT/NormalDepth',
      resolution,
      overscan,
      history: 1,
      depthHistory: true,
      samples,
      sampler: null,
      format: normalFormat,
      variant: 'textureLoad',
      depthStencil,
      colorSpace: 'linear',
    }),
  ];

  return gather(targets, (targets: OffscreenRenderContext[]) => {
    return yeet({
      buffers: { oit: targets },
    });
  });
}, 'OITBuffer');

export const DEFAULT_OIT_OPTIONS = {
};

export const parseOITOptions = (opt: boolean | Partial<OITOptions>) => ({
  ...DEFAULT_OIT_OPTIONS,
  ...(
    opt === true ? {} : opt
  ),
});
