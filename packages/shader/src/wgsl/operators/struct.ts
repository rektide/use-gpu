import type { UniformAttribute } from '../../types.ts';
import { makeStructType } from '../../util/operators/struct.ts';

export const makeStructDefinition = (
  name: string,
  fields: UniformAttribute[],
) => {
  return (
`struct ${name} {
  ${fields.map((f) => `${f.name}: ${f.format},`).join("\n  ")}
};
`
  );
}

export const structType = makeStructType(makeStructDefinition);
