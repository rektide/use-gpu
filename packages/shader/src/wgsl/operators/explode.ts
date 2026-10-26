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
`fn ${ns}${f.name}(i: ${arg}) -> ${f.format} {
  return ${source}[i].${f.name};
}`
    ).join("\n") + "\n"
  );
}

export const explode = makeExplode(makeExplodeAccessor, bundleToAttribute);
