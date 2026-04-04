import type { EaseTypeImpl, Lerpable } from '../types';
import { cubicBezier, clerp, sqr } from '@use-gpu/core';
import { clone, for2, zip2, zip4 } from './zip';

export const EaseAngle: EaseTypeImpl<Lerpable> = {
  spline: (a: Lerpable, b: Lerpable, knots?: Lerpable[]) => {
    if (knots) {
      const [k1, k2] = knots;
      if (!k1 || !k2) throw new Error("Spline ease needs 2 knots");

      const ak1 = clone(k1);
      const ak2 = clone(k2);
      const ab = clone(b);

      zip2(ak1, a, k1, (a, b) => clerp(a, b, 1));
      zip2(ak2, ak1, k2, (a, b) => clerp(a, b, 1));
      zip2(ab, ak2, b, (a, b) => clerp(a, b, 1));

      return (target: Lerpable, t: number) =>
        zip4(target, a, ak1, ak2, ab,
          (a: number, k1: number, k2: number, b: number) => {
            return cubicBezier(t, a, k1, k2, b);
          }
        );
    }
    else {
      return (target: Lerpable, t: number) =>
        zip2(target, a, b,
          (a: number, b: number) => clerp(a, b, t)
        );
    }
  },
  lerp: (target: Lerpable, a: Lerpable, b: Lerpable, t: number) => {
    return zip2(target, a, b, (a: number, b: number) => clerp(a, b, t));
  },
  measure: (a: Lerpable, b: Lerpable) => {
    let d = 0;
    for2(a, b, (a: number, b: number) => { d += sqr(a - clerp(a, b, 1)); });
    return Math.sqrt(d);
  },
};
