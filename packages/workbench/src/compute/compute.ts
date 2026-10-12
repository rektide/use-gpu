import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { AggregatedCalls } from '../pass/types';

import { use, memo, multiGather, useMemo } from '@use-gpu/live';

import { PreCommandPass, PostCommandPass } from '../pass/command-pass';
import { ComputePass } from '../pass/compute-pass';
import { DispatchPass } from '../pass/dispatch-pass';
import { ReadbackPass } from '../pass/readback-pass';

export type ComputeProps = PropsWithChildren<{
  immediate?: boolean,
}>;

export const Compute: LC<ComputeProps> = memo((props: ComputeProps) => {
  const {
    immediate,
    children,
  } = props;

  const Resume = (calls: AggregatedCalls) =>
    useMemo(() => {
      const props = {calls, immediate};
      return [
        calls.dispatch ? use(DispatchPass, props) : null,
        calls.pre ? use(PreCommandPass, props) : null,
        calls.computePre || calls.computePost ? use(ComputePass, props) : null,
        calls.post ? use(PostCommandPass, props) : null,
        calls.readback ? use(ReadbackPass, props) : null,
      ];
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [calls, immediate]);

  return (
    multiGather(children, Resume)
  );
}, 'Compute');
