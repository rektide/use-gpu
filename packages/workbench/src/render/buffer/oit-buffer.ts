import type { LC } from '@use-gpu/live';
import type { OffscreenRenderContext } from '@use-gpu/core';
import type { OITOptions } from '../../pass/types';

import { use, gather, yeet, memo } from '@use-gpu/live';

import { RenderTarget, getCombinedRenderTarget } from '../render-target';

export type OITBufferProps = {
  oit?: OITOptions,
};

export const OIT_DEPTH_FORMAT = 'depth32float';
export const OIT_NORMAL_FORMAT = 'rg8uint';
export const OIT_MOTION_FORMATS = ['rg16float', 'r16float'];

export const OITBuffer: LC = memo((props: OITBufferProps) => {
  const targets = [
    use(RenderTarget, {
      label: 'OIT/Transparency',
      sampler: null,
      format: 'rgba16float',
      variant: 'textureLoad',
      depthStencil: null,
      colorSpace: 'linear',
      blend: {
        color: { srcFactor: 'one', dstFactor: 'one' },
        alpha: { srcFactor: 'one', dstFactor: 'one' },
      }
    }),
    use(RenderTarget, {
      label: 'OIT/Revealage',
      sampler: null,
      format: 'r16float',
      variant: 'textureLoad',
      depthStencil: null,
      colorSpace: 'linear',
      backgroundColor: [1, 1, 1, 1],
      blend: {
        color: { srcFactor: 'zero', dstFactor: 'one-minus-src-alpha' },
        alpha: { srcFactor: 'zero', dstFactor: 'one-minus-src-alpha' },
      },
    }),
  ];

  return gather(targets, (targets: OffscreenRenderContext[]) => {
    const mrt = getCombinedRenderTarget(targets);
    return yeet({
      targets: { oit: [mrt] },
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
