import type { GPUDeviceMount } from './types';

export type GPUDeviceOptions = {
  required: GPUFeatureName[],
  optional: GPUFeatureName[],
  limits: Record<string, number>,
};

// Get GPU adapter from navigator
export const getGPUAdapter = async () => {
  if (!navigator.gpu) throw new Error("WebGPU not supported in browser");

  const adapter = await navigator.gpu.requestAdapter({
    powerPreference: "high-performance",
  });
  if (!adapter) throw new Error("Cannot get WebGPU adapter");

  return adapter;
}

// Mount GPU device using adapter
export const mountGPUDevice = async (
  adapter: GPUAdapter,
  options: GPUDeviceOptions,
): Promise<GPUDeviceMount> => {
  const {required, optional, limits} = options;

  const features = required.slice();
  for (const f of optional) if (adapter.features.has(f)) features.push(f);

  const device = await adapter.requestDevice({
    requiredFeatures: features,
    requiredLimits: limits,
  });
  if (!device) throw new Error("Cannot get WebGPU device");

  return {adapter, device};
}

// Make WebGPU presentation context on a canvas
export const makePresentationContext = (
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  format: GPUTextureFormat,
): GPUCanvasContext => {
  const gpuContext = canvas.getContext("webgpu") as unknown as GPUCanvasContext | null;
  if (!gpuContext) throw new Error("Cannot get WebGPU Canvas context");

  const descriptor = {
    device,
    format,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
    alphaMode: "premultiplied",
  };

  // @ts-ignore
  gpuContext.configure(descriptor);

  // @ts-ignore
  return gpuContext;
}

// Given a DOM selector, adopt a <canvas>, or create one inside any other tag.
export const makeOrAdoptCanvas = (selector: string): [HTMLCanvasElement, () => void] => {

  const el = document.querySelector(selector);
  if (!el) throw new Error(`Cannot find ${selector} in DOM`);

  const {tagName} = el;
  if (tagName === 'CANVAS') return [el as HTMLCanvasElement, () => {}];

  const canvas = document.createElement('canvas');
  el.appendChild(canvas);

  return [canvas, () => el.removeChild(canvas)];
}
