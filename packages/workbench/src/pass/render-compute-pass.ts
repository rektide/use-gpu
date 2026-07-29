import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { ComputeToPass, ComputeCounter, LightEnv } from './types';

import { yeet, memo } from '@use-gpu/live';
import { QueueReconciler, useInspectable } from '@use-gpu/frame';

import { COMPUTE_PHASE_TAGS } from '../queue/dispatch';
import { useDeviceContext } from '../providers/device-provider';
import { usePassContext } from '../providers/pass-provider';

import { useApplyPassBindGroup } from './bindings';
import { toArray } from './util';

const {quote} = QueueReconciler;

export type RenderComputePassProps = PropsWithChildren<{
  env: {
    light?: LightEnv,
  },
  calls: {
    computePre?: ComputeToPass[],
    computePost?: ComputeToPass[],
  },
  immediate?: boolean,
}>;

const label = 'RenderComputePass';
const LABEL = { label };

/** Compute pass.

Executes all compute calls. Can optionally run immediately instead of per-frame.
*/
export const makeRenderComputePass = (phase: 'pre' | 'post'): LC<RenderComputePassProps> => memo((props: RenderComputePassProps) => {
  const {
    env,
    immediate,
    calls,
  } = props;

  const label = phase[0].toUpperCase() + phase.slice(1) + 'RenderComputePass';
  const LABEL = { label };

  const inspect = useInspectable();

  const device = useDeviceContext();

  const {
    bindGroups: {color: bindGroup},
  } = usePassContext();
  const {bindPass, dataBindings} = useApplyPassBindGroup(env, bindGroup, label);

  const computes = toArray(calls[COMPUTE_PHASE_TAGS[phase]] as ComputeToPass[]);

  const inspected = inspect({
    pass: {
      bindings: dataBindings,
    },
    render: {
      workgroups: 0,
      samples: 0,
    },
  });

  const run = () => {
    let ws = 0;
    let ss = 0;

    const countDispatch = (w: number, s: number) => { ws += w; ss += s; };

    if (computes.length) {
      const commandEncoder = device.createCommandEncoder(LABEL);

      const passEncoder = commandEncoder.beginComputePass();
      bindPass?.(passEncoder);
      for (const f of computes) f(passEncoder, countDispatch);
      passEncoder.end();

      const command = commandEncoder.finish();
      device.queue.submit([command]);
    }

    inspected.render.workgroups = ws;
    inspected.render.samples = ss;

    return null;
  };

  return immediate ? run() : quote(yeet(run));
}, phase[0].toUpperCase() + phase.slice(1) + 'RenderComputePass');

export const PreRenderComputePass = makeRenderComputePass('pre');
export const PostRenderComputePass = makeRenderComputePass('post');
