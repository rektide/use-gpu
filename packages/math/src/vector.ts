// Binary dot-like operator
const binary = (f: (a: number, b: number) => number) => (a: number[], b: number[]) => {
  const {length} = a;
  const c = a.slice();
  for (let i = 0; i < length; ++i) {
    c[i] = f(a[i], b[i]);
  }
  return c;
}

// Unary reduction operator
const reduce = (f: (a: number, b: number, i: number) => number) => (v: number[], accum: number = 0) => {
  const {length} = v;
  for (let i = 0; i < length; ++i) {
    accum = f(accum, v[i], i);
  }
  return accum;
}

// Binary reduction operator
const reduce2 = (f: (a: number, b: number, c: number, i: number) => number) => (a: number[], b: number[], accum: number = 0) => {
  const {length} = a;
  for (let i = 0; i < length; ++i) {
    accum = f(accum, a[i], b[i], i);
  }
  return accum;
}

// Scalar operators
const plus     = (x: number, y: number) => x + y;
const minus    = (x: number, y: number) => x - y;
const multiply = (x: number, y: number) => x * y;
const divide   = (x: number, y: number) => x / y;
const minimum  = (x: number, y: number) => Math.min(x, y);
const maximum  = (x: number, y: number) => Math.max(x, y);

const plus2  = (x: number, y: number) => x + y*y;
const mad    = (x: number, y: number, z: number) => x + y*z;
const madl2  = (x: number, y: number, z: number) => x + (y - z) * (y - z);

// Vector operators
const add    = binary(plus);
const sub    = binary(minus);
const mul    = binary(multiply);
const div    = binary(divide);
const dot    = reduce2(mad);
const adds   = (a: number[], s: number) => a.map(x => x + s);
const subs   = (a: number[], s: number) => a.map(x => x - s);
const muls   = (a: number[], s: number) => a.map(x => x * s);
const mins   = (a: number[], b: number) => a.map((_, i) => Math.min(a[i], b));
const maxs   = (a: number[], b: number) => a.map((_, i) => Math.max(a[i], b));
const scale  = muls;

const sum    = reduce(plus);
const len2   = reduce(plus2);
const len    = (a: number[]) => Math.sqrt(len2(a));
const dist2  = reduce2(madl2);
const dist   = (a: number[], b: number[]) => Math.sqrt(dist2(a, b));

const abs    = (a: number[]) => a.map(x => Math.abs(x));
const unit   = (a: number[]) => {
  const l = len(a);
  return scale(a, l ? 1/l : 0);
};

const minEl  = (a: number[])    => reduce(minimum)(a, Infinity);
const maxEl  = (a: number[])    => reduce(maximum)(a, -Infinity);

const min    = (a: number[], b: number[]) => a.map((_, i) => Math.min(a[i], b[i]));
const max    = (a: number[], b: number[]) => a.map((_, i) => Math.max(a[i], b[i]));
const clamp  = (vector: number[], a: number = 0, b: number = 1) => vector.map(v => Math.max(a, Math.min(b, v)));

const lerp    = (a: number[], b: number[], t: number) => add(a, scale(sub(b, a), t));
const project = (a: number[], n: number[]) => sub(a, scale(n, dot(a, n)));
const select  = (a: number[], b: number[], m: number[]) => m.map((s, i) => s ? b[i] : a[i]);

export const Vector = {
  binary,
  reduce,
  reduce2,
  add,
  sub,
  mul,
  div,
  dot,
  adds,
  subs,
  muls,
  mins,
  maxs,
  scale,
  sum,
  len2,
  len,
  dist2,
  dist,
  abs,
  unit,
  minEl,
  maxEl,
  min,
  max,
  clamp,
  lerp,
  project,
  select,
};
