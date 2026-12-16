import { describe, expect, it, vi } from "vitest";

// `@use-gpu/workbench`'s root barrel re-exports `@use-gpu/glyph` (Rust WASM)
// and `.wgsl` modules, which are unavailable in plain Node Vitest runs.
// Redirect `@use-gpu/workbench` to the real pure-CPU geometry builders so all
// 7 primitive shapes are tested against the actual Use.GPU implementations.
vi.mock("@use-gpu/workbench", async () => {
  const [{ makeBoxGeometry }, { makePlaneGeometry }, { makeSphereGeometry }] = await Promise.all([
    import("../../workbench/src/primitives/geometry/box"),
    import("../../workbench/src/primitives/geometry/plane"),
    import("../../workbench/src/primitives/geometry/sphere"),
  ]);
  return { makeBoxGeometry, makePlaneGeometry, makeSphereGeometry };
});

import {
  makeCapsuleGeometry,
  makeConeGeometry,
  makeCylinderGeometry,
  makePrimitiveGeometry,
  makeTorusGeometry,
} from "./primitives";
import type { At3dPrimitiveShape } from "./types";

const ALL_SHAPES: At3dPrimitiveShape[] = [
  "box",
  "sphere",
  "plane",
  "cylinder",
  "cone",
  "torus",
  "capsule",
];

const CUSTOM_INDEXED_SHAPES: At3dPrimitiveShape[] = ["cylinder", "cone", "torus", "capsule"];

describe("makePrimitiveGeometry", () => {
  for (const shape of ALL_SHAPES) {
    it(`builds valid CPUGeometry for "${shape}"`, () => {
      const geom = makePrimitiveGeometry(shape);

      expect(geom.count).toBeGreaterThan(0);
      expect(geom.count % 3).toBe(0);

      const positions = geom.attributes.positions as Float32Array;
      const normals = geom.attributes.normals as Float32Array;
      const uvs = geom.attributes.uvs as Float32Array;

      expect(positions).toBeInstanceOf(Float32Array);
      expect(normals).toBeInstanceOf(Float32Array);
      expect(uvs).toBeInstanceOf(Float32Array);

      expect(geom.formats.positions).toBe("vec4<f32>");
      expect(geom.formats.normals).toBe("vec4<f32>");
      expect(geom.formats.uvs).toBe("vec4<f32>");

      expect(positions.length % 4).toBe(0);
      expect(normals.length).toBe(positions.length);
      expect(uvs.length).toBe(positions.length);

      const vertexCount = positions.length / 4;
      expect(vertexCount).toBeGreaterThan(0);

      for (let i = 0; i < vertexCount; i++) {
        const o = i * 4;
        const px = positions[o];
        const py = positions[o + 1];
        const pz = positions[o + 2];
        const pw = positions[o + 3];
        expect(Number.isFinite(px)).toBe(true);
        expect(Number.isFinite(py)).toBe(true);
        expect(Number.isFinite(pz)).toBe(true);
        expect(pw).toBe(1);

        const nx = normals[o];
        const ny = normals[o + 1];
        const nz = normals[o + 2];
        const nw = normals[o + 3];
        expect(Number.isFinite(nx)).toBe(true);
        expect(Number.isFinite(ny)).toBe(true);
        expect(Number.isFinite(nz)).toBe(true);
        expect(nw).toBe(0);

        const nLen = Math.hypot(nx, ny, nz);
        expect(nLen).toBeCloseTo(1, 4);

        expect(Number.isFinite(uvs[o])).toBe(true);
        expect(Number.isFinite(uvs[o + 1])).toBe(true);
      }

      const indices = geom.attributes.indices as Uint16Array | undefined;
      if (indices) {
        expect(indices).toBeInstanceOf(Uint16Array);
        expect(geom.formats.indices).toBe("u16");
        expect(indices.length).toBe(geom.count);
        for (let i = 0; i < indices.length; i++) {
          expect(indices[i]).toBeGreaterThanOrEqual(0);
          expect(indices[i]).toBeLessThan(vertexCount);
        }
      } else {
        expect(vertexCount).toBe(geom.count);
      }
    });
  }

  for (const shape of CUSTOM_INDEXED_SHAPES) {
    it(`has consistent outward CCW triangle winding for "${shape}"`, () => {
      const geom = makePrimitiveGeometry(shape);
      const positions = geom.attributes.positions as Float32Array;
      const normals = geom.attributes.normals as Float32Array;
      const indices = geom.attributes.indices as Uint16Array;

      let nonDegenerateCount = 0;
      for (let t = 0; t < indices.length; t += 3) {
        const i0 = indices[t] * 4;
        const i1 = indices[t + 1] * 4;
        const i2 = indices[t + 2] * 4;

        const e1x = positions[i1] - positions[i0];
        const e1y = positions[i1 + 1] - positions[i0 + 1];
        const e1z = positions[i1 + 2] - positions[i0 + 2];

        const e2x = positions[i2] - positions[i0];
        const e2y = positions[i2 + 1] - positions[i0 + 1];
        const e2z = positions[i2 + 2] - positions[i0 + 2];

        const fx = e1y * e2z - e1z * e2y;
        const fy = e1z * e2x - e1x * e2z;
        const fz = e1x * e2y - e1y * e2x;
        const fLen = Math.hypot(fx, fy, fz);
        if (fLen < 1e-8) continue;

        nonDegenerateCount++;
        const avgNx = normals[i0] + normals[i1] + normals[i2];
        const avgNy = normals[i0 + 1] + normals[i1 + 1] + normals[i2 + 1];
        const avgNz = normals[i0 + 2] + normals[i1 + 2] + normals[i2 + 2];

        const dot = fx * avgNx + fy * avgNy + fz * avgNz;
        expect(dot).toBeGreaterThan(0);
      }

      expect(nonDegenerateCount).toBeGreaterThan(0);
    });
  }

  it("respects unit-scale bounds on custom primitive builders", () => {
    const checkBounds = (
      positions: Float32Array,
      expectedMin: [number, number, number],
      expectedMax: [number, number, number],
    ) => {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < positions.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          if (positions[i + c] < min[c]) min[c] = positions[i + c];
          if (positions[i + c] > max[c]) max[c] = positions[i + c];
        }
      }
      for (let c = 0; c < 3; c++) {
        expect(min[c]).toBeCloseTo(expectedMin[c], 2);
        expect(max[c]).toBeCloseTo(expectedMax[c], 2);
      }
    };

    checkBounds(
      makeCylinderGeometry().attributes.positions as Float32Array,
      [-0.5, -0.5, -0.5],
      [0.5, 0.5, 0.5],
    );
    checkBounds(
      makeConeGeometry().attributes.positions as Float32Array,
      [-0.5, -0.5, -0.5],
      [0.5, 0.5, 0.5],
    );
    checkBounds(
      makeTorusGeometry().attributes.positions as Float32Array,
      [-0.5, -0.5, -0.15],
      [0.5, 0.5, 0.15],
    );
    checkBounds(
      makeCapsuleGeometry().attributes.positions as Float32Array,
      [-0.25, -0.5, -0.25],
      [0.25, 0.5, 0.25],
    );
  });
});
