import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { CommandToBuffer } from './types';

import { yeet, memo } from '@use-gpu/live';
import { QueueReconciler } from '@use-gpu/frame';

import { useDeviceContext } from '../providers/device-provider';
import { toArray } from './util';

const {quote} = QueueReconciler;

export type CommandPassProps = PropsWithChildren<{
  calls: {
    pre?: CommandToBuffer[],
    post?: CommandToBuffer[],
  },
  immediate?: boolean,
}>;

/** Command pass.

Executes raw WebGPU commands.
*/
const makeCommandPass = (phase: 'pre' | 'post'): LC<CommandPassProps> => memo((props: CommandPassProps) => {
  const {
    immediate,
    calls,
  } = props;

  const device = useDeviceContext();

  const commands = toArray(calls[phase] as CommandToBuffer[]);

  const run = () => {
    const queue: GPUCommandBuffer[] = []
    for (const f of commands) {
      const q = f();
      if (Array.isArray(q)) queue.push(...q);
      else if (q) queue.push(q);
    }

    device.queue.submit(queue);

    return null;
  };

  return immediate ? run() : quote(yeet(run));
}, phase[0].toUpperCase() + phase.slice(1) + 'CommandPass');

export const PreCommandPass = makeCommandPass('pre');
export const PostCommandPass = makeCommandPass('post');
