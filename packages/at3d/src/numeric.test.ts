import { describe, expect, it } from 'vitest';
import {
  assertValidCborFloat,
  classifyCborNumber,
  decodeNumber,
  decodeVec2,
  decodeVec3,
  decodeVec3Object,
  encodeVec2,
  encodeVec3,
  encodeVec3Object,
  isValidNumber,
  normalizeFiniteNumber,
} from './numeric';

describe('ATProto `number` proposal helpers (Bryan Newbold "But Does It Float?")', () => {
  it('encodes and decodes finite numbers and normalizes -0 to 0', () => {
    expect(normalizeFiniteNumber(0)).toBe(0);
    expect(Object.is(normalizeFiniteNumber(-0), 0)).toBe(true);
    expect(normalizeFiniteNumber(1.5707963)).toBe(1.5707963);
    expect(normalizeFiniteNumber(Math.PI, { maxDecimals: 4 })).toBe(3.1416);

    expect(decodeNumber(42)).toBe(42);
    expect(Object.is(decodeNumber(-0), 0)).toBe(true);
    expect(decodeNumber(-9.81)).toBe(-9.81);
  });

  it('rejects non-finite numbers and non-number wire values', () => {
    expect(() => normalizeFiniteNumber(Number.NaN)).toThrow(RangeError);
    expect(() => normalizeFiniteNumber(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => normalizeFiniteNumber(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
    expect(() => normalizeFiniteNumber(1.5, { maxDecimals: -1 })).toThrow(RangeError);

    expect(() => decodeNumber('1.23')).toThrow(TypeError);
    expect(() => decodeNumber(Number.NaN)).toThrow(TypeError);
    expect(() => decodeNumber(null)).toThrow(TypeError);
    expect(isValidNumber('1.23')).toBe(false);
    expect(isValidNumber(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidNumber(1.23)).toBe(true);
  });

  it('classifies CBOR int64 vs float64 and rejects whole-number CBOR floats', () => {
    expect(classifyCborNumber(0)).toBe('int64');
    expect(classifyCborNumber(123)).toBe('int64');
    expect(classifyCborNumber(-42)).toBe('int64');
    expect(classifyCborNumber(1.5)).toBe('float64');
    expect(classifyCborNumber(-9.81)).toBe('float64');

    expect(assertValidCborFloat(1.5)).toBe(1.5);
    expect(() => assertValidCborFloat(1.0)).toThrow(RangeError);
    expect(() => assertValidCborFloat(0)).toThrow(RangeError);
  });

  it('encodes and decodes vec2, vec3, and {x, y, z} objects', () => {
    expect(encodeVec3([1, -2.5, -0])).toEqual([1, -2.5, 0]);
    expect(decodeVec3([1, -2.5, 0])).toEqual([1, -2.5, 0]);
    expect(() => decodeVec3([1, 2])).toThrow(TypeError);

    expect(decodeVec2(encodeVec2([2, 3.5]))).toEqual([2, 3.5]);
    expect(() => decodeVec2([1, 2, 3])).toThrow(TypeError);

    expect(encodeVec3Object([1, 2.25, 3])).toEqual({ x: 1, y: 2.25, z: 3 });
    expect(decodeVec3Object(encodeVec3Object({ x: 1, y: 2.25, z: 3 }))).toEqual([1, 2.25, 3]);
    expect(() => decodeVec3Object(null)).toThrow(TypeError);
  });
});
