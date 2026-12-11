/**
 * AT Protocol `number` validation & CBOR canonicalization helpers.
 *
 * Implements Bryan Newbold's `number` proposal from
 * "But Does It Float? Whither floating point numbers in the atproto data model"
 * (October 29, 2026 — https://bnewbold.leaflet.pub/3myzwz2tvgk26), which aligns
 * directly with the `"type": "number"` fields in `at3d.app`'s draft schemas:
 *
 * - Plain finite JSON numbers on the wire (`0`, `1`, `1.5708`), normalizing
 *   `-0` to `+0` and rejecting `NaN` / `±Infinity`.
 * - For deterministic DAG-CBOR content addressing, whole numbers serialize as
 *   CBOR `int64` and non-integers serialize as CBOR `float64`; CBOR decoders
 *   must reject float64 values that represent whole integers.
 */

import type { At3dVec3Object, Vec2, Vec3 } from './types';

export type NumberEncodeOptions = {
  /** Optional decimal rounding precision (e.g. `6` for millimeter/microradian hygiene). */
  maxDecimals?: number;
};

export type CborNumericKind = 'int64' | 'float64';

/** Normalize `-0` to `+0` and reject `NaN` / `±Infinity`. */
export function normalizeFiniteNumber(value: number, options?: NumberEncodeOptions): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`Expected finite number, got ${String(value)}`);
  }
  let out = value;
  if (options?.maxDecimals != null) {
    const decimals = options.maxDecimals;
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 15) {
      throw new RangeError(`maxDecimals must be an integer in [0, 15], got ${decimals}`);
    }
    const factor = 10 ** decimals;
    out = Math.round(out * factor) / factor;
  }
  return Object.is(out, -0) ? 0 : out;
}

/**
 * Validate and decode a finite JSON number value from wire data.
 * Rejects non-numbers, `NaN`, and `±Infinity`; normalizes `-0` to `0`.
 */
export function decodeNumber(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    throw new TypeError(`Expected finite JSON number, got ${typeof raw}: ${String(raw)}`);
  }
  return Object.is(raw, -0) ? 0 : raw;
}

/** Type guard for finite JSON numbers. */
export function isValidNumber(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isFinite(raw);
}

/**
 * CBOR encoding classification per Bryan Newbold's `number` proposal:
 * whole numbers within safe integer range encode as `int64`; non-integers encode
 * as `float64`.
 */
export function classifyCborNumber(value: number): CborNumericKind {
  const n = normalizeFiniteNumber(value);
  return Number.isSafeInteger(n) ? 'int64' : 'float64';
}

/**
 * CBOR float64 decoding validation per Bryan Newbold's `number` proposal:
 * a CBOR float64 value MUST NOT represent a whole integer (integers must have
 * been encoded as CBOR int64 for deterministic CIDs).
 */
export function assertValidCborFloat(value: number): number {
  const n = normalizeFiniteNumber(value);
  if (Number.isInteger(n)) {
    throw new RangeError(
      `Invalid canonical CBOR float64: whole integer ${n} must be encoded as CBOR int64`,
    );
  }
  return n;
}

// ---------------------------------------------------------------------------
// Vector helpers
// ---------------------------------------------------------------------------

export function encodeVec3(
  vec: readonly [number, number, number],
  options?: NumberEncodeOptions,
): Vec3 {
  return [
    normalizeFiniteNumber(vec[0], options),
    normalizeFiniteNumber(vec[1], options),
    normalizeFiniteNumber(vec[2], options),
  ];
}

export function decodeVec3(raw: unknown): Vec3 {
  if (!Array.isArray(raw) || raw.length !== 3) {
    throw new TypeError(
      `Expected 3-element vector, got ${Array.isArray(raw) ? `length ${raw.length}` : typeof raw}`,
    );
  }
  return [decodeNumber(raw[0]), decodeNumber(raw[1]), decodeNumber(raw[2])];
}

export function encodeVec2(
  vec: readonly [number, number],
  options?: NumberEncodeOptions,
): Vec2 {
  return [
    normalizeFiniteNumber(vec[0], options),
    normalizeFiniteNumber(vec[1], options),
  ];
}

export function decodeVec2(raw: unknown): Vec2 {
  if (!Array.isArray(raw) || raw.length !== 2) {
    throw new TypeError(
      `Expected 2-element vector, got ${Array.isArray(raw) ? `length ${raw.length}` : typeof raw}`,
    );
  }
  return [decodeNumber(raw[0]), decodeNumber(raw[1])];
}

export function encodeVec3Object(
  vec: readonly [number, number, number] | At3dVec3Object,
  options?: NumberEncodeOptions,
): At3dVec3Object {
  const [x, y, z] = 'x' in vec ? [vec.x, vec.y, vec.z] : vec;
  return {
    x: normalizeFiniteNumber(x, options),
    y: normalizeFiniteNumber(y, options),
    z: normalizeFiniteNumber(z, options),
  };
}

export function decodeVec3Object(raw: unknown): Vec3 {
  if (!raw || typeof raw !== 'object') {
    throw new TypeError(`Expected {x, y, z} object, got ${typeof raw}`);
  }
  const obj = raw as Record<string, unknown>;
  return [decodeNumber(obj.x), decodeNumber(obj.y), decodeNumber(obj.z)];
}
