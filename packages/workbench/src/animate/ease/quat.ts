import type { EaseTypeImpl } from '../types';
import { cubicBezier } from '@use-gpu/core';
import { quat } from 'gl-matrix';
import { zip4 } from './zip';

export const EaseQuat: EaseTypeImpl<quat> = {
  spline: (a: quat, b: quat, knots?: quat[]) => {
    if (knots) {
      const [k1, k2] = knots;
      if (!k1 || !k2) throw new Error("Spline ease needs 2 knots");

      const ak1 = quat.clone(k1);
      const ak2 = quat.clone(k2);
      const ab = quat.clone(b);

      quat.slerp(ak1, a, k1, 1);
      quat.slerp(ak2, ak1, k2, 1);
      quat.slerp(ab, ak2, b, 1);

      return (target: quat, t: number) => {
        zip4(target, a, k1, k2, b,
          (a: number, k1: number, k2: number, b: number) => cubicBezier(t, a, k1, k2, b)
        );
        quat.normalize(target, target);
        return target;
      };
    }
    else {
      return (target: quat, t: number) => quat.slerp(target, a, b, t);
    }
  },
  lerp: (target: quat, a: quat, b: quat, t: number) => {
    return quat.slerp(target, a, b, t);
  },
  measure: (a: quat, b: quat) => {
    return quat.getAngle(a, b);
  },
};
