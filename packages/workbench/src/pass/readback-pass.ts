import type { LC, PropsWithChildren, LiveElement, ArrowFunction } from '@use-gpu/live';

import { use, yeet, memo } from '@use-gpu/live';
import { QueueReconciler, Await } from '@use-gpu/frame';
import { toArray } from './util';

const {quote} = QueueReconciler;

export type ReadbackPassProps = PropsWithChildren<{
  calls: {
    readback?: ArrowFunction[],
  },
}>;

/** Readback pass.

Executes all readback calls and awaits promises for readback.
*/
export const ReadbackPass: LC<ReadbackPassProps> = memo((props: ReadbackPassProps) => {
  const {
    calls,
  } = props;

  const readback = toArray(calls['readback'] as ArrowFunction[]);

  return quote(yeet(() => {

    let deferred: Promise<LiveElement>[] | null = null;
    for (const f of readback) {
      const d = f();
      if (d) {
        if (!deferred) deferred = [];
        deferred.push(d);
      }
    }

    return deferred ? use(Await, {all: deferred}) : null;
  }));
}, 'ReadbackPass');
