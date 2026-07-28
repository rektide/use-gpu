import type { LC, LiveElement, PropsWithChildren } from '@use-gpu/live';

import { provide, wrap, useAwait, useResource } from '@use-gpu/live';
import { injectMethodLogger } from '@use-gpu/core';
import { Queue } from '@use-gpu/frame';
import { DeviceContext } from '@use-gpu/workbench';

import { GPUDeviceOptions, getGPUAdapter, mountGPUDevice } from '../web';

const REQUIRED_EXTENSIONS: GPUFeatureName[] = [];
const OPTIONAL_EXTENSIONS: GPUFeatureName[] = ["rg11b10ufloat-renderable", "depth32float-stencil8", "shader-f16"];

const REQUIRED_LIMITS: Record<string, number> = {};

export type ErrorRenderer = (e: Error) => LiveElement;

export type WebGPUProps = PropsWithChildren<{
  required?: GPUFeatureName[],
  optional?: GPUFeatureName[],
  limits?: Record<string, number>,

  config?: (adapter: GPUAdapter) => Partial<GPUDeviceOptions>,

  fallback: LiveElement | ErrorRenderer,
  onError?: (error: Error) => void,

  debug?: boolean,
}>;

export const WebGPU: LC<WebGPUProps> = (props: WebGPUProps) => {
  const {
    required = REQUIRED_EXTENSIONS,
    optional = OPTIONAL_EXTENSIONS,
    limits = REQUIRED_LIMITS,
    config,

    fallback,
    onError,

    debug,
    children,
  } = props;

  const [result, error] = useAwait(async () => {
    const adapter = await getGPUAdapter();
    const options = {
      required,
      optional,
      limits,
      ...(config ? config(adapter) : undefined),
    };
    return mountGPUDevice(adapter, options);
  }, [
    ...required, null,
    ...optional, null,
    ...Object.keys(limits),
    ...Object.values(limits),
    config,
    debug
  ]);

  useResource((dispose) => {
    if (!result) return;

    const {device} = result;
    const handler = (event: any) => {
      onError
      ? onError(event.error)
      : console.error(event.error.message);
    };

    device.addEventListener('uncapturederror', handler);
    dispose(() => device.removeEventListener('uncapturederror', handler));

    if (debug) injectMethodLogger(device, 'WebGPU');
  }, [onError, result, debug]);

  return (
    result ? provide(DeviceContext, result.device, wrap(Queue, children)) :
    error ? (typeof fallback === 'function' ? fallback(error) : fallback) : null
  );
};


