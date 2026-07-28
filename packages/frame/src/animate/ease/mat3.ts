import type { EaseTypeImpl } from '../types';
import { sqr } from '@use-gpu/core';
import { for2 } from './zip';
import { vec2, mat3 } from 'gl-matrix';

import { EaseNumber } from './number';

const decomposeMatrix = (m: mat3) => {
  const p = vec2.create();
  const s = vec2.create();

  vec2.set(p, m[6], m[7]);
  vec2.set(s, Math.hypot(m[0], m[1]), Math.hypot(m[3], m[4]));

  const r = [Math.atan2(m[1], m[0])];

  const m2 = mat3.create();

  mat3.identity(m2);
  mat3.translate(m2, m2, p);
  mat3.rotate(m2, m2, r[0]);
  mat3.scale(m2, m2, s);

  mat3.invert(m2, m2);
  mat3.multiply(m2, m, m2);

  return {p, r, s, m: m2};
};

const vp = vec2.create();
const vr = new Float32Array([0]);
const vs = vec2.create();
const vm = mat3.create();

export const EaseMat3: EaseTypeImpl<mat3> = {
  spline: (a: mat3, b: mat3, knots?: mat3[]) => {
    const am = decomposeMatrix(a);
    const bm = decomposeMatrix(b);

    let easeP, easeR, easeS, easeM;

    if (knots) {
      const [k1, k2] = knots;
      if (!k1 || !k2) throw new Error("Spline ease needs 2 knots");

      const k1m = decomposeMatrix(k1);
      const k2m = decomposeMatrix(k2);

      easeP = EaseNumber.spline(am.p, bm.p, [k1m.p, k2m.p]);
      easeR = EaseNumber.spline(am.r, bm.r, [k1m.r, k2m.r]);
      easeS = EaseNumber.spline(am.s, bm.s, [k1m.s, k2m.s]);
      easeM = EaseNumber.spline(am.m, bm.m, [k1m.m, k2m.m]);
    }
    else {
      easeP = EaseNumber.spline(am.p, bm.p);
      easeR = EaseNumber.spline(am.r, bm.r);
      easeS = EaseNumber.spline(am.s, bm.s);
      easeM = EaseNumber.spline(am.m, bm.m);
    }

    return (target: mat3, t: number) => {
      easeP(vp, t);
      easeR(vr, t);
      easeS(vs, t);
      easeM(vm, t);

      mat3.identity(target);
      mat3.translate(target, target, vp);
      mat3.rotate(target, target, vr[0]);
      mat3.scale(target, target, vs);

      mat3.multiply(target, vm, target);
      return target;
    };
  },
  auto: (a: mat3, b: mat3, c: mat3, d: mat3) => {
    const am = decomposeMatrix(a);
    const bm = decomposeMatrix(b);
    const cm = decomposeMatrix(c);
    const dm = decomposeMatrix(d);

    const [p1, p2] = EaseNumber.auto(am.p, bm.p, cm.p, dm.p);
    const [r1, r2] = EaseNumber.auto(am.r, bm.r, cm.r, dm.r);
    const [s1, s2] = EaseNumber.auto(am.s, bm.s, cm.s, dm.s);
    const [m1, m2] = EaseNumber.auto(am.m, bm.m, cm.m, dm.m);

    const k1 = mat3.create();
    const k2 = mat3.create();

    mat3.identity(k1);
    mat3.translate(k1, k1, p1 as vec2);
    mat3.rotate(k1, k1, (r1 as Float32Array)[0]);
    mat3.scale(k1, k1, s1 as vec2);

    mat3.multiply(k1, m1 as mat3, k1);

    mat3.identity(k2);
    mat3.translate(k2, k2, p2 as vec2);
    mat3.rotate(k2, k2, (r2 as Float32Array)[0]);
    mat3.scale(k2, k2, s2 as vec2);

    mat3.multiply(k2, m2 as mat3, k2);

    return [k1, k2];
  },
  lerp: (target: mat3, a: mat3, b: mat3, t: number) => {
    const am = decomposeMatrix(a);
    const bm = decomposeMatrix(b);

    const easeP = EaseNumber.spline(am.p, bm.p);
    const easeR = EaseNumber.spline(am.r, bm.r);
    const easeS = EaseNumber.spline(am.s, bm.s);
    const easeM = EaseNumber.spline(am.m, bm.m);

    easeP(vp, t);
    easeR(vr, t);
    easeS(vs, t);
    easeM(vm, t);

    mat3.identity(target);
    mat3.translate(target, target, vp);
    mat3.rotate(target, target, vr[0]);
    mat3.scale(target, target, vs);

    mat3.multiply(target, vm, target);
    return target;
  },
  measure: (a: mat3, b: mat3) => {
    let d = 0;
    for2(a, b, (a: number, b: number) => { d += sqr(a - b); });
    return Math.sqrt(d);
  },
};
