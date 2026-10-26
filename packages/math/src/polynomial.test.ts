import { describe, it, expect } from 'vitest';
import { solveCubic, solveQuartic } from './polynomial';

const { abs } = Math;

describe('polynomial', () => {
  
  it('solves cubics with 1 real root', () => {
    for (let i = 0; i < 100; ++i) {
      const r = (Math.random() * 2 - 1) * 10;
      const o = (Math.random() * 10);

      const a = 1;
      const b = -r;
      const c = o;
      const d = -r*o;

      const s = solveCubic(a, b, c, d);

      expect(s.length).toBe(1);
      expect(abs(r - s[0])).toBeLessThan(1e-5);
    }
  });

  it('solves cubics with 3 real roots', () => {
    for (let i = 0; i < 100; ++i) {
      const r1 = (Math.random() * 2 - 1) * 10;
      const r2 = (Math.random() * 2 - 1) * 10;
      const r3 = (Math.random() * 2 - 1) * 10;

      const a = 1;
      const b = -r1 - r2 - r3;
      const c = r1*r2 + r2*r3 + r1*r3;
      const d = -r1*r2*r3;

      const s = solveCubic(a, b, c, d);

      const ref = [...new Set([r1, r2, r3])];
      ref.sort((a, b) => a - b);
      s.sort((a, b) => a - b);

      expect(ref.length).toBe(s.length);
      for (let i = 0; i < ref.length; ++i) {
        expect(abs(ref[i] - s[i])).toBeLessThan(1e-5);
      }
    }
  });

  it('solves a cubic with 2 real roots', () => {
    const r1 = 1;
    const r2 = 1;
    const r3 = 2;

    const a = 1;
    const b = -r1 - r2 - r3;
    const c = r1*r2 + r2*r3 + r1*r3;
    const d = -r1*r2*r3;

    const s = solveCubic(a, b, c, d);

    const ref = [...new Set([r1, r2, r3])];
    ref.sort((a, b) => a - b);
    s.sort((a, b) => a - b);

    if (ref.length !== s.length) console.log(s, ref)

    expect(ref.length).toBe(s.length);
    for (let i = 0; i < ref.length; ++i) {
      expect(abs(ref[i] - s[i])).toBeLessThan(1e-5);
    }
  });

  it('solves quartics without real roots', () => {
    for (let i = 0; i < 100; ++i) {
      const o = Math.random() * 10;
      const s = solveQuartic(2, 0, 1, 0.01, o);
      expect(s.length).toBe(0);
    }
  });

  it('solves quartics with 2 real roots', () => {
    for (let i = 0; i < 100; ++i) {
      const r1 = (Math.random() * 2 - 1) * 10;
      const r2 = (Math.random() * 2 - 1) * 10;
      const o = Math.random() * 10;

      const a = 1;
      const b = -(r1 + r2);
      const c = r1*r2 + o;
      const d = -o * (r1 + r2);
      const e = o*r1*r2;

      const s = solveQuartic(a, b, c, d, e);

      const ref = [...new Set([r1, r2])];
      ref.sort((a, b) => a - b);
      s.sort((a, b) => a - b);

      expect(ref.length).toBe(s.length);
      for (let i = 0; i < ref.length; ++i) {
        expect(abs(ref[i] - s[i])).toBeLessThan(1e-5);
      }
    }
  });

  it('solves quartics with 4 real roots', () => {
    for (let i = 0; i < 100; ++i) {
      const r1 = (Math.random() * 2 - 1) * 10;
      const r2 = (Math.random() * 2 - 1) * 10;
      const r3 = (Math.random() * 2 - 1) * 10;
      const r4 = (Math.random() * 2 - 1) * 10;

      const a = 1;
      const b = -(r1 + r2 + r3 + r4);
      const c = r1*r2 + r1*r3 + r1*r4 + r2*r3 + r2*r4 + r3*r4;
      const d = -(r1*r2*r3 + r1*r2*r4 + r1*r3*r4 + r2*r3*r4);
      const e = r1*r2*r3*r4;

      const s = solveQuartic(a, b, c, d, e);

      const ref = [...new Set([r1, r2, r3, r4])];
      ref.sort((a, b) => a - b);
      s.sort((a, b) => a - b);

      expect(ref.length).toBe(s.length);
      for (let i = 0; i < ref.length; ++i) {
        expect(abs(ref[i] - s[i])).toBeLessThan(1e-5);
      }
    }
  });

  it('solves a quartic with 1 double real root', () => {
    const r1 = 1;
    const r2 = 1;
    const o = 2;

    const a = 1;
    const b = -(r1 + r2);
    const c = r1*r2 + o;
    const d = -o * (r1 + r2);
    const e = o*r1*r2;

    const s = solveQuartic(a, b, c, d, e);

    const ref = [...new Set([r1, r2])];
    ref.sort((a, b) => a - b);
    s.sort((a, b) => a - b);

    expect(ref.length).toBe(s.length);
    for (let i = 0; i < ref.length; ++i) {
      expect(abs(ref[i] - s[i])).toBeLessThan(1e-5);
    }
  });

  it('solves a quartic with two double real roots', () => {
    const r1 = 1;
    const r2 = 1;
    const r3 = 2;
    const r4 = 2;

    const a = 1;
    const b = -(r1 + r2 + r3 + r4);
    const c = r1*r2 + r1*r3 + r1*r4 + r2*r3 + r2*r4 + r3*r4;
    const d = -(r1*r2*r3 + r1*r2*r4 + r1*r3*r4 + r2*r3*r4);
    const e = r1*r2*r3*r4;

    const s = solveQuartic(a, b, c, d, e);

    const ref = [...new Set([r1, r2, r3, r4])];
    ref.sort((a, b) => a - b);
    s.sort((a, b) => a - b);

    expect(ref.length).toBe(s.length);
    for (let i = 0; i < ref.length; ++i) {
      expect(abs(ref[i] - s[i])).toBeLessThan(1e-5);
    }
  });

  it('solves a quartic with a triple real root', () => {
    const r1 = 1;
    const r2 = 2;
    const r3 = 2;
    const r4 = 2;

    const a = 1;
    const b = -(r1 + r2 + r3 + r4);
    const c = r1*r2 + r1*r3 + r1*r4 + r2*r3 + r2*r4 + r3*r4;
    const d = -(r1*r2*r3 + r1*r2*r4 + r1*r3*r4 + r2*r3*r4);
    const e = r1*r2*r3*r4;

    const s = solveQuartic(a, b, c, d, e);

    const ref = [...new Set([r1, r2, r3, r4])];
    ref.sort((a, b) => a - b);
    s.sort((a, b) => a - b);

    expect(ref.length).toBe(s.length);
    for (let i = 0; i < ref.length; ++i) {
      expect(abs(ref[i] - s[i])).toBeLessThan(1e-5);
    }
  });
  
  it('solves a tricky quartic', () => {
    const a = 498.4564188167538;
    const b = 0;
    const c = 338.3861132296026;
    const d = -3.4180052332958785e-11;
    const e = 57.42987582313735;

    const s = solveQuartic(a, b, c, d, e);
    expect(s.length).toBe(0);
  });
  
});
