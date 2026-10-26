import type { ShaderModule, ShaderDefine, LambdaSource, StorageSource, TextureSource, DataBinding } from './types.ts';

import { makeBindingAccessors, makeUniformRender } from './gen.ts';
import { makeResolveBindings, getBindingArgument } from '../util/bind.ts';
import { VIRTUAL_BINDGROUP } from './constants.ts';

import { attributeToFields } from './shader.ts';

export { bindBundle, bindModule } from '../util/bind.ts';

const getVirtualBindGroup = (
  defines?: Record<string, ShaderDefine>
) => defines ? getBindingArgument(defines[VIRTUAL_BINDGROUP]) : "VIRTUAL";

export const bindingToModule = (
  binding: DataBinding,
): ShaderModule => {
  const {attribute: {name}, lambda} = binding;
  const links = makeBindingAccessors([binding]);
  const module = links[name];
  return {...module, entry: !lambda ? name : undefined };
}

export const bindingsToModules = (
  bindings: DataBinding[],
): Record<string, ShaderModule> => {
  return makeBindingAccessors(bindings);
}

export const sourceToModule = <T>(
  source: ShaderModule | LambdaSource<T> | StorageSource | TextureSource | any,
): ShaderModule | null => {
  if (source == null) return null;

  const s = source as any;
  if (s.shader) return s.shader as ShaderModule;
  else if (s.module || s.table) return source as ShaderModule;
  return null;
}

export const resolveBindings = makeResolveBindings(attributeToFields, makeUniformRender, getVirtualBindGroup);
