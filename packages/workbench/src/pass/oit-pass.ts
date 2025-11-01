import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { XY } from '@use-gpu/core';
import { OITOptions } from '../pass/types';

import { use, yeet, memo, gather, useOne, useRef } from '@use-gpu/live';

import { useDebugContext } from '../providers/debug-provider';
import { useDeviceContext } from '../providers/device-provider';
import { usePassContext } from '../providers/pass-provider';
import { QueueReconciler } from '../reconcilers/index';

import { useInspectable } from '../hooks/useInspectable'

import { useApplyPassBindGroup } from '../pass/bindings';
import { getRenderPassDescriptor } from './util';

//import { OITDispatch } from '../render/dispatch/oit-dispatch';

const {quote} = QueueReconciler;

type OITCommand = (
  commandEncoder: GPUCommandEncoder,
) => void;

export type OITPassProps = {
  env: {
    light: any,
  },
  oit: OITOptions,
};

const ZERO: XY = [0, 0];

const label = '<OITPass>';

/** OIT render pass.
*/
export const OITPass: LC<OITPassProps> = memo((props: PropsWithChildren<OITPassProps>) => {
  const {
    env,
    oit: oitOptions,
  } = props;

  const inspect = useInspectable();

  const device = useDeviceContext();
  const {
    buffers: {oit},
    bindGroups: {pre: bindGroup},
    views: {pre: {uniforms}},
  } = usePassContext();

  const [normalContext, resolveContext] = oit;

  const {bindPass, dataBindings} = useApplyPassBindGroup(env, bindGroup, label);
  const {layout: globalLayout} = bindGroup;

  const normalPassDescriptor = useOne(() =>
    getRenderPassDescriptor(normalContext, {label: 'OITPass/NormalDepth'}),
    normalContext);

  const resolvePassDescriptor = useOne(() =>
    getRenderPassDescriptor(resolveContext, {label: 'OITPass/Resolve'}),
    resolveContext);

  const resolveOIT = useOne(() => [
    use(OITDispatch, {
      ...oitOptions,
      mode: 'normal',
      targetContext: normalContext,
      descriptor: normalPassDescriptor,
    }),
    use(OITDispatch, {
      ...oitOptions,
      mode: 'resolve',
      targetContext: resolveContext,
      descriptor: resolvePassDescriptor,
      bindPass,
    }),
  ], [oit, oitOptions, globalLayout]);

  inspect({
    output: {
      sources: [
        normalContext.source,
        normalContext.depth,
        resolveContext.source,
      ],
    },
    pass: uniforms,
    bindings: dataBindings,
  });

  return gather(resolveOIT, (calls: {oit: OITCommand}[]) => {

    return quote(yeet(() => {
      const commandEncoder = device.createCommandEncoder();

      // Resolve OIT
      calls.forEach(({oit: f}) => f(commandEncoder));

      const command = commandEncoder.finish();
      device.queue.submit([command]);

      return null;
    }));
  });
}, 'OITPass');


