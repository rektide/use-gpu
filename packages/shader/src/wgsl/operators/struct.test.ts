import { describe, it, expect } from 'vitest';
import { loadModule } from '../shader.ts';
import { bindBundle } from '../bind.ts';
import { linkBundle } from '../link.ts';
import { structType } from './struct.ts';

describe('struct', () => {

  it('makes a struct', () => {

    const type = structType([
      {name: 'foo', format: 'vec2<f32>'},
      {name: 'bar', format: 'u32'},
    ]);

    const code = `@link struct T;
fn main() -> T { };
`;

    const main = loadModule(code, 'main');
    const bound = bindBundle(main, {T: type});

    const recode = linkBundle(bound);
    expect(recode).toMatchSnapshot();
  });

});