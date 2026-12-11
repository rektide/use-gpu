import { describe, expect, it } from 'vitest';
import { mat4, vec3 } from 'gl-matrix';
import { composeTransform } from '../../../scene/src/lib/compose';
import { radiansToDegrees } from '../scene';
import type { Vec3 } from '../types';
import { eulerRadToLightDirection, radiansToFovDeg } from './light-utils';

describe('eulerRadToLightDirection', () => {
  it('points along -Z at identity rotation', () => {
    expect(eulerRadToLightDirection([0, 0, 0])).toEqual([0, 0, -1]);
  });

  it('pitches straight down at rx = -PI/2 and up at rx = +PI/2', () => {
    const down = eulerRadToLightDirection([-Math.PI / 2, 0, 0]);
    expect(down[0]).toBeCloseTo(0, 10);
    expect(down[1]).toBeCloseTo(-1, 10);
    expect(down[2]).toBeCloseTo(0, 10);

    const up = eulerRadToLightDirection([Math.PI / 2, 0, 0]);
    expect(up[0]).toBeCloseTo(0, 10);
    expect(up[1]).toBeCloseTo(1, 10);
    expect(up[2]).toBeCloseTo(0, 10);
  });

  it('yaws -Z around +Y and ignores Z roll', () => {
    const left = eulerRadToLightDirection([0, Math.PI / 2, 0]);
    expect(left[0]).toBeCloseTo(-1, 10);
    expect(left[1]).toBeCloseTo(0, 10);
    expect(left[2]).toBeCloseTo(0, 10);

    const right = eulerRadToLightDirection([0, -Math.PI / 2, 0]);
    expect(right[0]).toBeCloseTo(1, 10);
    expect(right[1]).toBeCloseTo(0, 10);
    expect(right[2]).toBeCloseTo(0, 10);

    const rolled = eulerRadToLightDirection([0, 0, 1.234]);
    expect(rolled).toEqual([0, 0, -1]);
  });

  it('matches Use.GPU composeTransform rotation of [0, 0, -1] for arbitrary Euler angles', () => {
    const cases: Vec3[] = [
      [-Math.PI / 4, 0, 0],
      [-Math.PI / 3, Math.PI / 4, 0],
      [0.35, -0.8, 0.9],
      [-0.6, 1.2, -0.4],
      [Math.PI / 6, Math.PI, 0.2],
    ];

    for (const rotRad of cases) {
      const rotDeg = new Float32Array([
        radiansToDegrees(rotRad[0]),
        radiansToDegrees(rotRad[1]),
        radiansToDegrees(rotRad[2]),
      ]);
      const m = mat4.create();
      composeTransform(m, null, rotDeg, null, null, null, 'xyz');

      const expected = vec3.transformMat4(vec3.create(), vec3.fromValues(0, 0, -1), m);
      const actual = eulerRadToLightDirection(rotRad);

      expect(Math.hypot(actual[0], actual[1], actual[2])).toBeCloseTo(1, 10);
      expect(actual[0]).toBeCloseTo(expected[0], 6);
      expect(actual[1]).toBeCloseTo(expected[1], 6);
      expect(actual[2]).toBeCloseTo(expected[2], 6);
    }
  });
});

describe('radiansToFovDeg', () => {
  it('converts spot half-angle radians to full-cone FOV degrees clamped to [1, 180]', () => {
    expect(radiansToFovDeg(Math.PI / 4)).toBeCloseTo(90, 10);
    expect(radiansToFovDeg(Math.PI / 6)).toBeCloseTo(60, 10);
    expect(radiansToFovDeg(Math.PI / 2)).toBeCloseTo(180, 10);
    expect(radiansToFovDeg(Math.PI)).toBe(180);
    expect(radiansToFovDeg(0)).toBe(1);
    expect(radiansToFovDeg(-0.5)).toBe(1);
  });
});
