import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { Renderable } from './types';
import { OITOptions } from '../pass/types';

import { use, yeet, memo, gather, useOne } from '@use-gpu/live';

import { useDeviceContext } from '../providers/device-provider';
import { useRenderContext } from '../providers/render-provider';
import { usePassContext } from '../providers/pass-provider';
import { QueueReconciler } from '../reconcilers/index';

import { useInspectable } from '../hooks/useInspectable'

import { useApplyPassBindGroup } from '../pass/bindings';
import { getRenderPassDescriptor, drawToPass } from './util';

import { OITDispatch } from '../render/dispatch/oit-dispatch';

const {quote} = QueueReconciler;

type OITCommand = (
  commandEncoder: GPUCommandEncoder,
) => void;

export type OITPassProps = {
  env: {
    light: any,
  },
  calls: {
    oit?: Renderable[],
    debug?: Renderable[],
  },
  oit: OITOptions,
};

const label = 'OITPass';
const NO_OPS: any[] = [];
const toArray = <T>(x?: T[]): T[] => Array.isArray(x) ? x : NO_OPS;

/** OIT render pass.
*/
export const OITPass: LC<OITPassProps> = memo((props: PropsWithChildren<OITPassProps>) => {
  const {
    env,
    calls,
    oit: oitOptions,
  } = props;

  const inspect = useInspectable();

  const device = useDeviceContext();
  const renderContext = useRenderContext();

  const {
    targets: {oit},
    bindGroups: {color: bindGroup},
    views: {view: {cull, uniforms}},
  } = usePassContext();

  const [transparencyContext] = oit;

  const {bindPass, dataBindings} = useApplyPassBindGroup(env, bindGroup, label);

  const oits   = toArray(calls['oit']   as Renderable[]);
  const debugs = toArray(calls['debug'] as Renderable[]);

  const transparencyPassDescriptor = useOne(() =>
    getRenderPassDescriptor(transparencyContext, {label: 'OITPass/Transparency'}),
    transparencyContext);

  const resolvePassDescriptor = useOne(() =>
    getRenderPassDescriptor(renderContext, {label: 'OITPass/Resolve'}),
    renderContext);

  const debugPassDescriptor = useOne(() =>
    getRenderPassDescriptor(renderContext, {label: 'OITPass/Debug', overlay: true, merge: true}),
    renderContext);

  const resolveOIT = useOne(() => [
    use(OITDispatch, {
      ...oitOptions,
      mode: 'resolve',
      targetContext: renderContext,
      descriptor: resolvePassDescriptor,
      bindPass,
    }),
  ], [oit, oitOptions, renderContext]);

  const inspected = inspect({
    output: {
      sources: transparencyContext.sources,
    },
    pass: uniforms,
    bindings: dataBindings,
    render: {
      vertices: 0,
      triangles: 0,
    },
  });
  
  return gather(resolveOIT, (calls: {oit: OITCommand}[]) => {

    return quote(yeet(() => {
      let vs = 0;
      let ts = 0;

      const countGeometry = (v: number, t: number) => { vs += v; ts += t; };
      const commandEncoder = device.createCommandEncoder();

      // Draw transparency into MRT
      {
        const passEncoder = commandEncoder.beginRenderPass(transparencyPassDescriptor);
        bindPass?.(passEncoder);

        drawToPass(cull, oits, passEncoder, countGeometry, uniforms);

        passEncoder.end();
      }

      // Resolve OIT
      calls.forEach(({oit: f}) => f(commandEncoder));

      // Draw wireframes
      if (debugs.length) {
        const passEncoder = commandEncoder.beginRenderPass(debugPassDescriptor);
        bindPass?.(passEncoder);

        drawToPass(cull, debugs, passEncoder, countGeometry, uniforms);

        passEncoder.end();
      }

      const command = commandEncoder.finish();
      device.queue.submit([command]);

      inspected.render.vertices = vs;
      inspected.render.triangles = ts;

      return null;
    }));
  });
}, 'OITPass');


