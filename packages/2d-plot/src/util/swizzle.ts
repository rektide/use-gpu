import { mat3 } from 'gl-matrix';
import { makeParseBasis } from '@use-gpu/parse';
import zipObject from 'lodash/zipObject.js';

const parseAxes = makeParseBasis('xy');

const AXES = ['x', 'y'];
const SWIZZLES = ['xy', 'yx'];

export const makeSwizzleMatrix = (swizzle: string) => {
  const values = [];
  const n = swizzle.length;
  for (let i = 0; i < n; ++i) {
    const c = swizzle[i];
    if (c === 'x') values.push(1, 0, 0);
    if (c === 'y') values.push(0, 1, 0);
  }
  values.push(0, 0, 1);
  return (mat3.fromValues as any)(...values);
};

const SWIZZLE_MATRICES = zipObject(SWIZZLES, SWIZZLES.map(makeSwizzleMatrix));
export const swizzleMatrix = (m: mat3, swizzle: string) => mat3.copy(m, SWIZZLE_MATRICES[swizzle]);

export const toBasis = (axes: string): string => {
  return parseAxes(axes);
};

export const toOrder = (basis: string) => {
  return basis.split('').map(s => AXES.indexOf(s));
};

export const rotateBasis = (axes: string, n: number) => {
  while (n < 0) n += 2;
  while (n > 1) n -= 2;
  for (let i = 0; i < n; ++i) axes = ROTATE_BASIS[axes];
  return axes;
}

export const invertBasis = (axes: string) => INVERT_BASIS[axes] ?? 'xyzw';

export const INVERT_BASIS: Record<string, string> = {'xy': 'xy', 'yx': 'yx'};
export const ROTATE_BASIS: Record<string, string> = {'xy': 'yx', 'yx': 'xy'};
