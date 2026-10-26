import { describe, it, expect } from 'vitest';
import { GLSLModules } from './glsl.test.data.ts';
import { parseShader } from './shader.ts';
import { addASTSerializer } from '../test/snapshot.ts';

addASTSerializer(expect);

describe('shader', () => {

  it('parses', () => {
    const code = GLSLModules['getQuadVertex'];
    const tree = parseShader(code);
    expect(tree).toBeTruthy();
  });

});
