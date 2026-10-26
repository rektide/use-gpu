import type { UniformAttribute } from '../../types.ts';
import { makeStructType } from '../../util/operators/struct.ts';

export const makeStructDefinition = (
  name: string,
  fields: UniformAttribute[],
) => {
  return (
`struct ${name} {
  ${fields.map((f) => `${f.format} ${f.name};`).join("\n  ")}
};
`
  );
}

export const structType = makeStructType(makeStructDefinition);
