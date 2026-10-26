/** @module Shader */
import GLSL from './glsl/index.ts';
import WGSL from './wgsl/index.ts';

export const GLSLLinker = GLSL;
export const WGSLLinker = WGSL;

export { getBundleHash, getBundleKey, getBundleEntry, getBundleLabel, toBundle, toModule } from './util/index.ts';
export * from './types.ts';
