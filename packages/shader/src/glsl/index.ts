import {
  loadModule,
  loadModuleWithCache,
  loadStaticModule,
  transpileGLSL,
  bindEntryPoint,
  defineConstants,
  makeModuleCache,

  bundleToAttribute,
  bundleToAttributes,
  bundleToBindings,
  attributeToFields,

  glsl, float, int, uint,
  symbolDictionary,
} from './shader.ts';

import {
  bindBundle,
  bindModule,
  bindingsToModules,
  bindingToModule,
  sourceToModule,
  resolveBindings,
} from './bind.ts';

import {
  castTo,
  swizzleTo,
} from './operators/cast.ts';

import {
  chainTo,
} from './operators/chain.ts';

import {
  diffBy,
} from './operators/diff.ts';

import {
  explode,
} from './operators/explode.ts';

import {
  structType,
} from './operators/struct.ts';

import {
  linkBundle,
  linkModule,
  linkCode,
  getPreamble,
  setPreamble,
} from './link.ts';

import {
  makeASTParser,
  compressAST,
  decompressAST,
  rewriteUsingAST,
} from './ast.ts';

import {
  getBundleEntry,
  getBundleHash,
  getBundleKey,
  getBundleLabel,
  getBundleName,
} from '../util/bundle.ts';

import {
  decompressString,
} from '../util/tree.ts';

import { parser } from './grammar/glsl.ts';

export * from './types.ts';

export {
  loadModule,
  loadModuleWithCache,
  loadStaticModule,
  transpileGLSL,
  bindEntryPoint,
  defineConstants,
  makeModuleCache,

  bundleToAttribute,
  bundleToAttributes,
  bundleToBindings,
  attributeToFields,

  glsl, float, int, uint,
  symbolDictionary,
} from './shader.ts';

export {
  bindBundle,
  bindModule,
  bindingsToModules,
  bindingToModule,
  sourceToModule,
  resolveBindings,
} from './bind.ts';

export {
  castTo,
  swizzleTo,
} from './operators/cast.ts';

export {
  chainTo,
} from './operators/chain.ts';

export {
  diffBy,
} from './operators/diff.ts';

export {
  explode,
} from './operators/explode.ts';

export {
  structType,
} from './operators/struct.ts';

export {
  linkBundle,
  linkModule,
  linkCode,
  getPreamble,
  setPreamble,
} from './link.ts';

export {
  makeASTParser,
  compressAST,
  decompressAST,
  rewriteUsingAST,
} from './ast.ts';

export {
  getBundleEntry,
  getBundleHash,
  getBundleKey,
  getBundleLabel,
  getBundleName,
} from '../util/bundle.ts';

export {
  decompressString,
} from '../util/tree.ts';

export const GLSLLinker = {
  loadModule,
  loadModuleWithCache,
  loadStaticModule,
  transpileGLSL,
  bindEntryPoint,
  bundleToAttribute,
  bundleToAttributes,
  bundleToBindings,
  attributeToFields,

  glsl, float, int, uint,

  defineConstants,

  linkBundle,
  linkModule,
  linkCode,
  getPreamble,
  setPreamble,

  bindBundle,
  bindModule,
  bindingsToModules,
  bindingToModule,
  sourceToModule,
  resolveBindings,

  castTo,
  chainTo,
  diffBy,
  explode,
  swizzleTo,
  structType,

  makeASTParser,
  compressAST,
  decompressAST,
  rewriteUsingAST,

  makeModuleCache,

  getBundleEntry,
  getBundleHash,
  getBundleKey,
  getBundleLabel,
  getBundleName,

  decompressString,
  symbolDictionary,

  parser,
};

export { parser } from './grammar/glsl.ts';

export * from './types.ts';

export default GLSLLinker;