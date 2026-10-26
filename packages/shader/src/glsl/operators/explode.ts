import type { UniformAttribute } from '../../types.ts';
import { makeExplode } from '../../util/operators/explode.ts';
import { bundleToAttribute } from '../shader.ts';

export const makeExplodeAccessor = (
  ns: string,
  name: string,
  arg: string,
  source: string,
  fields: UniformAttribute[],
) => {
  return (
    fields.map((f) =>
`${f.format} ${ns}${f.name}(${arg} i) {
  return ${source}[i].${f.name};
}`
    ).join("\n")
  );
}

export const explode = makeExplode(makeExplodeAccessor, bundleToAttribute);
