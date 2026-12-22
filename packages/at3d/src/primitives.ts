/**
 * Unit primitive `CPUGeometry` builders for all 7 `app.at3d.scene` inline
 * primitive shapes (`box`, `sphere`, `cylinder`, `cone`, `torus`, `capsule`,
 * `plane`).
 *
 * Delegates `box`, `sphere`, and `plane` to `@use-gpu/workbench/geometry` and implements
 * `cylinder`, `cone`, `torus`, and `capsule` in the exact same `CPUGeometry`
 * layout (`vec4<f32>` positions/normals/uvs + `u16` indices).
 */

import type { CPUGeometry } from "@use-gpu/core";
import { makeNumberWriter } from "@use-gpu/core";
import {
  makeBoxGeometry,
  makePlaneGeometry,
  makeSphereGeometry,
} from "@use-gpu/workbench/geometry";
import type { At3dPrimitiveShape } from "./types";

const TAU = Math.PI * 2;

export type CylinderGeometryOptions = {
  radiusTop?: number;
  radiusBottom?: number;
  height?: number;
  radialSegments?: number;
};

export type ConeGeometryOptions = {
  radius?: number;
  height?: number;
  radialSegments?: number;
};

export type TorusGeometryOptions = {
  radius?: number;
  tube?: number;
  radialSegments?: number;
  tubularSegments?: number;
};

export type CapsuleGeometryOptions = {
  radius?: number;
  length?: number;
  capSegments?: number;
  radialSegments?: number;
};

/**
 * Unit Y-axis cylinder (`height = 1`, `radius = 0.5`) with smooth side normals
 * and flat top/bottom caps.
 */
export function makeCylinderGeometry({
  radiusTop = 0.5,
  radiusBottom = 0.5,
  height = 1,
  radialSegments = 32,
}: CylinderGeometryOptions = {}): CPUGeometry {
  const segs = Math.max(3, Math.floor(radialSegments));
  const halfH = height / 2;

  const sideVerts = 2 * (segs + 1);
  const capVerts = 1 + (segs + 1);
  const verts = sideVerts + capVerts * 2;
  const count = segs * 12;

  const positions = new Float32Array(verts * 4);
  const normals = new Float32Array(verts * 4);
  const uvs = new Float32Array(verts * 4);
  const indices = new Uint16Array(count);

  const { emit: emitPos } = makeNumberWriter(positions, 4);
  const { emit: emitNorm } = makeNumberWriter(normals, 4);
  const { emit: emitUV } = makeNumberWriter(uvs, 4);
  const { emit: emitIdx } = makeNumberWriter(indices, 1);

  const dr = radiusBottom - radiusTop;
  const slopeLen = Math.hypot(height, dr) || 1;
  const nr = height / slopeLen;
  const ny = dr / slopeLen;

  // Side barrel: bottom ring [0..segs], top ring [segs+1 .. 2*segs+1]
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const theta = u * TAU;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    emitPos(radiusBottom * sinT, -halfH, radiusBottom * cosT, 1);
    emitNorm(nr * sinT, ny, nr * cosT, 0);
    emitUV(u, 0, 0, 0);
  }
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const theta = u * TAU;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    emitPos(radiusTop * sinT, halfH, radiusTop * cosT, 1);
    emitNorm(nr * sinT, ny, nr * cosT, 0);
    emitUV(u, 1, 0, 0);
  }

  const topRingStart = segs + 1;
  for (let i = 0; i < segs; i++) {
    const b0 = i;
    const b1 = i + 1;
    const t0 = topRingStart + i;
    const t1 = topRingStart + i + 1;
    emitIdx(b0);
    emitIdx(b1);
    emitIdx(t0);
    emitIdx(b1);
    emitIdx(t1);
    emitIdx(t0);
  }

  // Top cap (+Y)
  const topCenterIdx = sideVerts;
  emitPos(0, halfH, 0, 1);
  emitNorm(0, 1, 0, 0);
  emitUV(0.5, 0.5, 0, 0);

  const topCapRimStart = topCenterIdx + 1;
  for (let i = 0; i <= segs; i++) {
    const theta = (i / segs) * TAU;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    emitPos(radiusTop * sinT, halfH, radiusTop * cosT, 1);
    emitNorm(0, 1, 0, 0);
    emitUV(0.5 + 0.5 * sinT, 0.5 + 0.5 * cosT, 0, 0);
  }
  for (let i = 0; i < segs; i++) {
    emitIdx(topCenterIdx);
    emitIdx(topCapRimStart + i);
    emitIdx(topCapRimStart + i + 1);
  }

  // Bottom cap (-Y)
  const botCenterIdx = sideVerts + capVerts;
  emitPos(0, -halfH, 0, 1);
  emitNorm(0, -1, 0, 0);
  emitUV(0.5, 0.5, 0, 0);

  const botCapRimStart = botCenterIdx + 1;
  for (let i = 0; i <= segs; i++) {
    const theta = (i / segs) * TAU;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    emitPos(radiusBottom * sinT, -halfH, radiusBottom * cosT, 1);
    emitNorm(0, -1, 0, 0);
    emitUV(0.5 + 0.5 * sinT, 0.5 - 0.5 * cosT, 0, 0);
  }
  for (let i = 0; i < segs; i++) {
    emitIdx(botCenterIdx);
    emitIdx(botCapRimStart + i + 1);
    emitIdx(botCapRimStart + i);
  }

  return {
    count,
    attributes: { positions, normals, uvs, indices },
    formats: {
      positions: "vec4<f32>",
      normals: "vec4<f32>",
      uvs: "vec4<f32>",
      indices: "u16",
    },
  };
}

/**
 * Unit Y-axis cone (`height = 1`, base `radius = 0.5`, apex at `y = +0.5`)
 * with smooth slanted side normals and a flat bottom cap.
 */
export function makeConeGeometry({
  radius = 0.5,
  height = 1,
  radialSegments = 32,
}: ConeGeometryOptions = {}): CPUGeometry {
  const segs = Math.max(3, Math.floor(radialSegments));
  const halfH = height / 2;

  const sideRimVerts = segs + 1;
  const sideApexVerts = segs;
  const capVerts = 1 + (segs + 1);
  const verts = sideRimVerts + sideApexVerts + capVerts;
  const count = segs * 6;

  const positions = new Float32Array(verts * 4);
  const normals = new Float32Array(verts * 4);
  const uvs = new Float32Array(verts * 4);
  const indices = new Uint16Array(count);

  const { emit: emitPos } = makeNumberWriter(positions, 4);
  const { emit: emitNorm } = makeNumberWriter(normals, 4);
  const { emit: emitUV } = makeNumberWriter(uvs, 4);
  const { emit: emitIdx } = makeNumberWriter(indices, 1);

  const slopeLen = Math.hypot(height, radius) || 1;
  const nr = height / slopeLen;
  const ny = radius / slopeLen;

  // Side base ring
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const theta = u * TAU;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    emitPos(radius * sinT, -halfH, radius * cosT, 1);
    emitNorm(nr * sinT, ny, nr * cosT, 0);
    emitUV(u, 0, 0, 0);
  }

  // Per-segment apex vertices so every apex normal is unit-length and smoothly angled.
  const apexStart = sideRimVerts;
  for (let i = 0; i < segs; i++) {
    const uMid = (i + 0.5) / segs;
    const thetaMid = uMid * TAU;
    emitPos(0, halfH, 0, 1);
    emitNorm(nr * Math.sin(thetaMid), ny, nr * Math.cos(thetaMid), 0);
    emitUV(uMid, 1, 0, 0);
  }

  for (let i = 0; i < segs; i++) {
    emitIdx(i);
    emitIdx(i + 1);
    emitIdx(apexStart + i);
  }

  // Bottom cap (-Y)
  const botCenterIdx = sideRimVerts + sideApexVerts;
  emitPos(0, -halfH, 0, 1);
  emitNorm(0, -1, 0, 0);
  emitUV(0.5, 0.5, 0, 0);

  const botRimStart = botCenterIdx + 1;
  for (let i = 0; i <= segs; i++) {
    const theta = (i / segs) * TAU;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    emitPos(radius * sinT, -halfH, radius * cosT, 1);
    emitNorm(0, -1, 0, 0);
    emitUV(0.5 + 0.5 * sinT, 0.5 - 0.5 * cosT, 0, 0);
  }

  for (let i = 0; i < segs; i++) {
    emitIdx(botCenterIdx);
    emitIdx(botRimStart + i + 1);
    emitIdx(botRimStart + i);
  }

  return {
    count,
    attributes: { positions, normals, uvs, indices },
    formats: {
      positions: "vec4<f32>",
      normals: "vec4<f32>",
      uvs: "vec4<f32>",
      indices: "u16",
    },
  };
}

/**
 * Unit XY-plane torus (`radius = 0.35`, `tube = 0.15`, outer diameter `1.0`).
 */
export function makeTorusGeometry({
  radius = 0.35,
  tube = 0.15,
  radialSegments = 16,
  tubularSegments = 32,
}: TorusGeometryOptions = {}): CPUGeometry {
  const rSegs = Math.max(3, Math.floor(radialSegments));
  const tSegs = Math.max(3, Math.floor(tubularSegments));

  const verts = (rSegs + 1) * (tSegs + 1);
  const count = rSegs * tSegs * 6;

  const positions = new Float32Array(verts * 4);
  const normals = new Float32Array(verts * 4);
  const uvs = new Float32Array(verts * 4);
  const indices = new Uint16Array(count);

  const { emit: emitPos } = makeNumberWriter(positions, 4);
  const { emit: emitNorm } = makeNumberWriter(normals, 4);
  const { emit: emitUV } = makeNumberWriter(uvs, 4);
  const { emit: emitIdx } = makeNumberWriter(indices, 1);

  for (let j = 0; j <= rSegs; j++) {
    const vFrac = j / rSegs;
    const v = vFrac * TAU;
    const cosV = Math.cos(v);
    const sinV = Math.sin(v);
    const ringR = radius + tube * cosV;

    for (let i = 0; i <= tSegs; i++) {
      const uFrac = i / tSegs;
      const u = uFrac * TAU;
      const cosU = Math.cos(u);
      const sinU = Math.sin(u);

      emitPos(ringR * cosU, ringR * sinU, tube * sinV, 1);
      emitNorm(cosV * cosU, cosV * sinU, sinV, 0);
      emitUV(uFrac, vFrac, 0, 0);
    }
  }

  const stride = tSegs + 1;
  for (let j = 0; j < rSegs; j++) {
    for (let i = 0; i < tSegs; i++) {
      const a = j * stride + i;
      const b = a + 1;
      const c = (j + 1) * stride + i;
      const d = c + 1;

      emitIdx(a);
      emitIdx(b);
      emitIdx(c);

      emitIdx(b);
      emitIdx(d);
      emitIdx(c);
    }
  }

  return {
    count,
    attributes: { positions, normals, uvs, indices },
    formats: {
      positions: "vec4<f32>",
      normals: "vec4<f32>",
      uvs: "vec4<f32>",
      indices: "u16",
    },
  };
}

/**
 * Unit Y-axis capsule (`radius = 0.25`, cylindrical `length = 0.5`, total
 * height `1.0` spanning `y ∈ [-0.5, 0.5]`).
 */
export function makeCapsuleGeometry({
  radius = 0.25,
  length = 0.5,
  capSegments = 8,
  radialSegments = 24,
}: CapsuleGeometryOptions = {}): CPUGeometry {
  const cSegs = Math.max(2, Math.floor(capSegments));
  const rSegs = Math.max(3, Math.floor(radialSegments));
  const halfLen = length / 2;
  const totalHeight = length + 2 * radius || 1;

  // Profile rings from south pole (-Y) to north pole (+Y)
  const rings: { y: number; ringR: number; ny: number; nr: number }[] = [];

  for (let k = 0; k <= cSegs; k++) {
    const phi = -Math.PI / 2 + (k / cSegs) * (Math.PI / 2);
    const cosP = Math.cos(phi);
    const sinP = Math.sin(phi);
    rings.push({
      y: -halfLen + radius * sinP,
      ringR: radius * cosP,
      ny: sinP,
      nr: cosP,
    });
  }

  for (let k = 0; k <= cSegs; k++) {
    const phi = (k / cSegs) * (Math.PI / 2);
    const cosP = Math.cos(phi);
    const sinP = Math.sin(phi);
    rings.push({
      y: halfLen + radius * sinP,
      ringR: radius * cosP,
      ny: sinP,
      nr: cosP,
    });
  }

  const ringCount = rings.length;
  const stride = rSegs + 1;
  const verts = ringCount * stride;
  const count = (ringCount - 1) * rSegs * 6;

  const positions = new Float32Array(verts * 4);
  const normals = new Float32Array(verts * 4);
  const uvs = new Float32Array(verts * 4);
  const indices = new Uint16Array(count);

  const { emit: emitPos } = makeNumberWriter(positions, 4);
  const { emit: emitNorm } = makeNumberWriter(normals, 4);
  const { emit: emitUV } = makeNumberWriter(uvs, 4);
  const { emit: emitIdx } = makeNumberWriter(indices, 1);

  for (let b = 0; b < ringCount; b++) {
    const { y, ringR, ny, nr } = rings[b];
    const v = (y + totalHeight / 2) / totalHeight;

    for (let a = 0; a <= rSegs; a++) {
      const u = a / rSegs;
      const theta = u * TAU;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      emitPos(ringR * sinT, y, ringR * cosT, 1);
      emitNorm(nr * sinT, ny, nr * cosT, 0);
      emitUV(u, v, 0, 0);
    }
  }

  for (let b = 0; b < ringCount - 1; b++) {
    for (let a = 0; a < rSegs; a++) {
      const i00 = b * stride + a;
      const i10 = i00 + 1;
      const i01 = (b + 1) * stride + a;
      const i11 = i01 + 1;

      emitIdx(i00);
      emitIdx(i10);
      emitIdx(i01);

      emitIdx(i10);
      emitIdx(i11);
      emitIdx(i01);
    }
  }

  return {
    count,
    attributes: { positions, normals, uvs, indices },
    formats: {
      positions: "vec4<f32>",
      normals: "vec4<f32>",
      uvs: "vec4<f32>",
      indices: "u16",
    },
  };
}

/**
 * Construct a unit-sized `CPUGeometry` for any `app.at3d.scene` inline
 * primitive shape.
 */
export function makePrimitiveGeometry(shape: At3dPrimitiveShape): CPUGeometry {
  switch (shape) {
    case "box":
      return makeBoxGeometry({ width: 1, height: 1, depth: 1 });
    case "sphere":
      return makeSphereGeometry({ width: 1, height: 1, depth: 1, axis: "y" });
    case "plane":
      return makePlaneGeometry({ width: 1, height: 1, axes: "xy" });
    case "cylinder":
      return makeCylinderGeometry();
    case "cone":
      return makeConeGeometry();
    case "torus":
      return makeTorusGeometry();
    case "capsule":
      return makeCapsuleGeometry();
  }
}
