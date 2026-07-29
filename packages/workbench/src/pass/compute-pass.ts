import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { ComputeToPass, ComputeCounter } from './types';

import { yeet, memo } from '@use-gpu/live';
import { QueueReconciler, useInspectable } from '@use-gpu/frame';

import { COMPUTE_PHASE_TAGS } from '../queue/dispatch';
import { useDeviceContext } from '../providers/device-provider';
import { toArray } from './util';

const {quote} = QueueReconciler;

export type ComputePassProps = PropsWithChildren<{
  calls: {
    computePre?: ComputeToPass[],
    computePost?: ComputeToPass[],
  },
  immediate?: boolean,
}>;

/** Compute pass.

Executes all compute calls. Can optionally run immediately instead of per-frame.
*/
export const makeComputePass = (phase?: 'pre' | 'post'): LC<ComputePassProps> => memo((props: ComputePassProps) => {
  const {
    immediate,
    calls,
  } = props;

  const inspect = useInspectable();

  const device = useDeviceContext();

  const computes = phase
    ? (toArray(calls[COMPUTE_PHASE_TAGS[phase]]) as ComputeToPass[]) :
    [
      ...(toArray(calls.computePre as ComputeToPass[])),
      ...(toArray(calls.computePost as ComputeToPass[])),
    ];

  const inspected = inspect({
    render: {
      workgroups: 0,
      samples: 0,
    },
  });

  const label = (phase ? phase[0].toUpperCase() + phase.slice(1) : '') + 'ComputePass';
  const LABEL = { label };

  const run = () => {
    let ws = 0;
    let ss = 0;

    const countDispatch = (w: number, s: number) => { ws += w; ss += s; };

    if (computes.length) {
      const commandEncoder = device.createCommandEncoder(LABEL);

      const passEncoder = commandEncoder.beginComputePass();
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

}, (phase ? phase[0].toUpperCase() + phase.slice(1) : '') + 'ComputePass');

export const PreComputePass = makeComputePass('pre');
export const PostComputePass = makeComputePass('post');
export const ComputePass = makeComputePass();
