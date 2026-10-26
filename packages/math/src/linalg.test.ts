import { describe, it, expect } from 'vitest';
import { solveLinearSystem, leastSquares, leastSquaresClosest, lagrangeMinimumTo } from './linalg';
import { Matrix } from './matrix';

const { mul } = Matrix;

describe('linalg', () => {

  it('solves a linear system', () => {
    const x = 2;
    const y = 3;

    const A = [
      [1, 2],
      [3, 4],
    ];

    const B = mul(A, [[x], [y]]);

    const s = solveLinearSystem(A, B);
    expect(s).toEqual([x, y]);
  });

  it('solves a least squares', () => {
    const A = [
      [1, 1],
      [1, 2],
      [2, 1],
    ];

    const B = [
      2,
      2,
      2,
    ];

    const s = solveLinearSystem(...leastSquares(A, B));
    expect(s[0]).toBeCloseTo(0.727272, 4);
    expect(s[1]).toBeCloseTo(0.727272, 4);
  });

  it('solves a least squares with attractor', () => {
    const A = [
      [1, 1],
      [1, 2],
      [2, 1],
    ];

    const B = [
      2,
      2,
      2,
    ];

    const P = [1, 1];

    const s = solveLinearSystem(...leastSquaresClosest(A, B, P));
    expect(s[0]).toBeCloseTo(0.75, 4);
    expect(s[1]).toBeCloseTo(0.75, 4);
  });

  it('solves lagrange multipliers', () => {
    const A = [
      [1, 1],
    ];

    const B = [
      2,
    ];

    const P = [1, 0];

    const s = solveLinearSystem(...lagrangeMinimumTo(A, B, P));
    expect(s[0]).toBeCloseTo(1.5, 4);
    expect(s[1]).toBeCloseTo(0.5, 4);
  });
});
