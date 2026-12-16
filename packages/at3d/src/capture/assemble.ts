/**
 * Pure-CPU post-processing for GPU compute capture readbacks.
 *
 * Unpacks the single packed `vec4<f32>` readback buffer emitted by our WGSL
 * compute bake kernels into glTF-ready `CapturedPrimitive` / `CapturedMesh`
 * payloads:
 * - Expands per-instance `triangle-strip` into `triangle-list` without bridging
 *   across adjacent instances.
 * - Filters spacer (`world.w === 0`), non-finite, and scissored-out triangles.
 * - Performs Tier-1 PBR material lifting: when `getSurface` (or vertex color)
 *   evaluates uniformly across all active vertices, lifts scalars directly into
 *   `CapturedMaterial` (`baseColorFactor`, `metallicFactor`, `roughnessFactor`,
 *   `emissiveFactor`); when colors vary spatially, preserves per-vertex `COLOR_0`.
 */

import type { CapturedMaterial, CapturedMesh, CapturedPrimitive, CapturedTopology } from "../glb";
import type { Vec3 } from "../types";

export type BakeCaptureMode = "shaded-surface" | "shaded-vertex" | "solid";

/** Number of `vec4<f32>` slots written per vertex for each compute bake mode. */
export const BAKE_VEC4_STRIDE: Record<BakeCaptureMode, number> = {
  "shaded-surface": 8,
  "shaded-vertex": 6,
  solid: 4,
};

export type CaptureGroupMeta = {
  /** Logical group / model display name */
  name: string;
  /** Optional deterministic record key (`rkey`) for `app.at3d.model` */
  rkey?: string;
};

export type RawCapturedDraw = {
  /** Optional debug label from the source `VirtualDraw` */
  label?: string;
  /** Optional `<At3dObject>` group metadata */
  group?: CaptureGroupMeta;
  /** Capture shader layout used for `packed` */
  mode: BakeCaptureMode;
  /** Primitive assembly topology of each instance */
  topology: CapturedTopology;
  /** Whether backface culling was disabled (`cullMode === 'none'`) */
  doubleSided: boolean;
  /** Vertices per instance */
  vertexCount: number;
  /** Number of instances */
  instanceCount: number;
  /** Packed `Float32Array` of `vertexCount * instanceCount * BAKE_VEC4_STRIDE[mode] * 4` floats */
  packed: Float32Array;
  /** Optional override material when known out-of-band */
  materialOverride?: CapturedMaterial;
};

export type AssembledDraw = {
  label?: string;
  group?: CaptureGroupMeta;
  primitive: CapturedPrimitive;
  materialLifted: boolean;
  hasVertexColors: boolean;
  activeTriangles: number;
  culledTriangles: number;
};

export type CapturedModelGroup = {
  name: string;
  rkey?: string;
  meshes: CapturedMesh[];
  activeTriangles: number;
  culledTriangles: number;
};

const UNIFORM_EPS = 1e-3;
const EMISSIVE_EPS = 1e-4;
const ALPHA_OPAQUE_EPS = 1 - 1e-3;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function isVertexValidAndUnscissored(
  packed: Float32Array,
  vertexIndex: number,
  floatsPerVertex: number,
  scissorSlotOffset: number,
): boolean {
  const base = vertexIndex * floatsPerVertex;
  const wx = packed[base];
  const wy = packed[base + 1];
  const wz = packed[base + 2];
  const ww = packed[base + 3];
  if (
    !Number.isFinite(wx) ||
    !Number.isFinite(wy) ||
    !Number.isFinite(wz) ||
    !Number.isFinite(ww)
  ) {
    return false;
  }
  // Use.GPU marks null/spacer triangles (e.g. `segment == 0`) with `world = vec4(0)`
  if (Math.abs(ww) < 1e-6) return false;

  const sBase = base + scissorSlotOffset * 4;
  if (
    packed[sBase] < 0 ||
    packed[sBase + 1] < 0 ||
    packed[sBase + 2] < 0 ||
    packed[sBase + 3] < 0
  ) {
    return false;
  }
  return true;
}

function isTriangleAreaValid(
  packed: Float32Array,
  i0: number,
  i1: number,
  i2: number,
  floatsPerVertex: number,
): boolean {
  const b0 = i0 * floatsPerVertex;
  const b1 = i1 * floatsPerVertex;
  const b2 = i2 * floatsPerVertex;

  const e1x = packed[b1] - packed[b0];
  const e1y = packed[b1 + 1] - packed[b0 + 1];
  const e1z = packed[b1 + 2] - packed[b0 + 2];

  const e2x = packed[b2] - packed[b0];
  const e2y = packed[b2 + 1] - packed[b0 + 1];
  const e2z = packed[b2 + 2] - packed[b0 + 2];

  const cx = e1y * e2z - e1z * e2y;
  const cy = e1z * e2x - e1x * e2z;
  const cz = e1x * e2y - e1y * e2x;

  return cx * cx + cy * cy + cz * cz > 1e-18;
}

/**
 * Unpack a single GPU-captured `VirtualDraw` readback into a `CapturedPrimitive`
 * ready for `buildGlb()`. Returns `null` if all triangles were culled/empty.
 */
export function assembleCapturedDraw(raw: RawCapturedDraw): AssembledDraw | null {
  const { mode, topology, doubleSided, vertexCount, instanceCount, packed } = raw;
  const totalVertices = vertexCount * instanceCount;
  if (totalVertices <= 0 || vertexCount < 3 || instanceCount <= 0) return null;

  const vec4Stride = BAKE_VEC4_STRIDE[mode];
  const floatsPerVertex = vec4Stride * 4;
  const requiredFloats = totalVertices * floatsPerVertex;
  if (packed.length < requiredFloats) {
    throw new RangeError(
      `Packed readback buffer too small for mode "${mode}": expected ${requiredFloats} floats, got ${packed.length}`,
    );
  }

  const scissorSlot = mode === "shaded-surface" ? 4 : mode === "shaded-vertex" ? 5 : 3;

  // Collect surviving triangle vertex triplets `(i0, i1, i2)` in global vertex space
  const triIndices: number[] = [];
  let culledTriangles = 0;

  for (let inst = 0; inst < instanceCount; inst++) {
    const instBase = inst * vertexCount;
    if (topology === "triangle-strip") {
      const stripTris = vertexCount - 2;
      for (let t = 0; t < stripTris; t++) {
        const i0 = instBase + t;
        const i1 = instBase + (t % 2 === 0 ? t + 1 : t + 2);
        const i2 = instBase + (t % 2 === 0 ? t + 2 : t + 1);
        if (
          isVertexValidAndUnscissored(packed, i0, floatsPerVertex, scissorSlot) &&
          isVertexValidAndUnscissored(packed, i1, floatsPerVertex, scissorSlot) &&
          isVertexValidAndUnscissored(packed, i2, floatsPerVertex, scissorSlot) &&
          isTriangleAreaValid(packed, i0, i1, i2, floatsPerVertex)
        ) {
          triIndices.push(i0, i1, i2);
        } else {
          culledTriangles++;
        }
      }
    } else {
      const triCount = Math.floor(vertexCount / 3);
      for (let t = 0; t < triCount; t++) {
        const i0 = instBase + t * 3;
        const i1 = i0 + 1;
        const i2 = i0 + 2;
        if (
          isVertexValidAndUnscissored(packed, i0, floatsPerVertex, scissorSlot) &&
          isVertexValidAndUnscissored(packed, i1, floatsPerVertex, scissorSlot) &&
          isVertexValidAndUnscissored(packed, i2, floatsPerVertex, scissorSlot) &&
          isTriangleAreaValid(packed, i0, i1, i2, floatsPerVertex)
        ) {
          triIndices.push(i0, i1, i2);
        } else {
          culledTriangles++;
        }
      }
    }
  }

  const outVertCount = triIndices.length;
  if (outVertCount === 0) return null;

  const activeTriangles = outVertCount / 3;
  const positions = new Float32Array(outVertCount * 3);
  const normals = mode !== "solid" ? new Float32Array(outVertCount * 3) : undefined;
  const tangents = mode !== "solid" ? new Float32Array(outVertCount * 4) : undefined;
  const uvs = new Float32Array(outVertCount * 2);
  const rawColors = new Float32Array(outVertCount * 4);

  const uvSlot = mode === "solid" ? 1 : 3;
  const colorSlot = mode === "shaded-surface" ? 5 : mode === "shaded-vertex" ? 4 : 2;

  let hasAnyNormal = false;
  let hasAnyTangent = false;
  let hasAnyUV = false;

  // Track color & PBR uniformity across active vertices
  let colorUniform = true;
  let refR = 1;
  let refG = 1;
  let refB = 1;
  let refA = 1;
  let minAlpha = 1;

  let metalSum = 0;
  let roughSum = 0;
  let emissiveR = 0;
  let emissiveG = 0;
  let emissiveB = 0;

  for (let v = 0; v < outVertCount; v++) {
    const src = triIndices[v] * floatsPerVertex;

    positions[v * 3] = packed[src];
    positions[v * 3 + 1] = packed[src + 1];
    positions[v * 3 + 2] = packed[src + 2];

    if (normals) {
      const nx = packed[src + 4];
      const ny = packed[src + 5];
      const nz = packed[src + 6];
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen > 1e-6 && Number.isFinite(nLen)) {
        normals[v * 3] = nx / nLen;
        normals[v * 3 + 1] = ny / nLen;
        normals[v * 3 + 2] = nz / nLen;
        hasAnyNormal = true;
      } else {
        normals[v * 3] = 0;
        normals[v * 3 + 1] = 1;
        normals[v * 3 + 2] = 0;
      }
    }

    if (tangents) {
      const tx = packed[src + 8];
      const ty = packed[src + 9];
      const tz = packed[src + 10];
      const tw = packed[src + 11];
      const tLen = Math.hypot(tx, ty, tz);
      if (tLen > 1e-6 && Number.isFinite(tLen)) {
        tangents[v * 4] = tx / tLen;
        tangents[v * 4 + 1] = ty / tLen;
        tangents[v * 4 + 2] = tz / tLen;
        tangents[v * 4 + 3] = tw < 0 ? -1 : 1;
        hasAnyTangent = true;
      } else {
        tangents[v * 4] = 1;
        tangents[v * 4 + 1] = 0;
        tangents[v * 4 + 2] = 0;
        tangents[v * 4 + 3] = 1;
      }
    }

    const u = packed[src + uvSlot * 4];
    const uvY = packed[src + uvSlot * 4 + 1];
    if (Number.isFinite(u) && Number.isFinite(uvY)) {
      uvs[v * 2] = u;
      uvs[v * 2 + 1] = uvY;
      if (Math.abs(u) > 1e-6 || Math.abs(uvY) > 1e-6) hasAnyUV = true;
    }

    const cr = clamp01(packed[src + colorSlot * 4]);
    const cg = clamp01(packed[src + colorSlot * 4 + 1]);
    const cb = clamp01(packed[src + colorSlot * 4 + 2]);
    const ca = clamp01(packed[src + colorSlot * 4 + 3]);

    rawColors[v * 4] = cr;
    rawColors[v * 4 + 1] = cg;
    rawColors[v * 4 + 2] = cb;
    rawColors[v * 4 + 3] = ca;

    if (ca < minAlpha) minAlpha = ca;
    if (v === 0) {
      refR = cr;
      refG = cg;
      refB = cb;
      refA = ca;
    } else if (
      colorUniform &&
      (Math.abs(cr - refR) > UNIFORM_EPS ||
        Math.abs(cg - refG) > UNIFORM_EPS ||
        Math.abs(cb - refB) > UNIFORM_EPS ||
        Math.abs(ca - refA) > UNIFORM_EPS)
    ) {
      colorUniform = false;
    }

    if (mode === "shaded-surface") {
      // Slot 6 = emissive, Slot 7 = material (metalness, roughness, occlusion, _)
      emissiveR += Math.max(0, packed[src + 24] || 0);
      emissiveG += Math.max(0, packed[src + 25] || 0);
      emissiveB += Math.max(0, packed[src + 26] || 0);
      metalSum += clamp01(packed[src + 28]);
      roughSum += clamp01(packed[src + 29]);
    }
  }

  let material: CapturedMaterial;
  let colors: Float32Array | undefined;
  let materialLifted = false;

  if (raw.materialOverride) {
    material = {
      ...raw.materialOverride,
      doubleSided: raw.materialOverride.doubleSided ?? doubleSided,
    };
    colors = colorUniform ? undefined : rawColors;
    materialLifted = true;
  } else {
    const isTranslucent = minAlpha < ALPHA_OPAQUE_EPS;
    const baseColorFactor: [number, number, number, number] = colorUniform
      ? [refR, refG, refB, refA]
      : [1, 1, 1, 1];

    const metallicFactor = mode === "shaded-surface" ? clamp01(metalSum / outVertCount) : 0;
    const roughnessFactor = mode === "shaded-surface" ? clamp01(roughSum / outVertCount) : 0.8;

    const avgEmissive: Vec3 = [
      emissiveR / outVertCount,
      emissiveG / outVertCount,
      emissiveB / outVertCount,
    ];
    const hasEmissive =
      mode === "shaded-surface" &&
      (avgEmissive[0] > EMISSIVE_EPS ||
        avgEmissive[1] > EMISSIVE_EPS ||
        avgEmissive[2] > EMISSIVE_EPS);

    material = {
      ...(raw.label ? { name: raw.label } : {}),
      baseColorFactor,
      metallicFactor,
      roughnessFactor,
      ...(hasEmissive ? { emissiveFactor: avgEmissive } : {}),
      ...(isTranslucent ? { alphaMode: "BLEND" } : {}),
      doubleSided,
    };

    colors = colorUniform ? undefined : rawColors;
    materialLifted = colorUniform || mode === "shaded-surface";
  }

  const primitive: CapturedPrimitive = {
    positions,
    positionStride: 3,
    ...(normals && hasAnyNormal ? { normals, normalStride: 3 } : {}),
    ...(tangents && hasAnyTangent ? { tangents } : {}),
    ...(hasAnyUV ? { uvs, uvStride: 2 } : {}),
    ...(colors ? { colors, colorStride: 4 } : {}),
    topology: "triangle-list",
    material,
  };

  return {
    ...(raw.label ? { label: raw.label } : {}),
    ...(raw.group ? { group: raw.group } : {}),
    primitive,
    materialLifted,
    hasVertexColors: Boolean(colors),
    activeTriangles,
    culledTriangles,
  };
}

/**
 * Group assembled draws by `<At3dObject>` capture group (or place ungrouped
 * draws into a single default group) ready for `buildGlb()` + `createAt3dBundle()`.
 */
export function groupCapturedDraws(
  draws: readonly AssembledDraw[],
  defaultGroupName = "CapturedScene",
): CapturedModelGroup[] {
  const byKey = new Map<string, CapturedModelGroup>();

  for (const draw of draws) {
    const groupName = draw.group?.name ?? defaultGroupName;
    const groupRkey = draw.group?.rkey;
    const key = groupRkey ? `rkey:${groupRkey}` : `name:${groupName}`;

    let bucket = byKey.get(key);
    if (!bucket) {
      bucket = {
        name: groupName,
        ...(groupRkey ? { rkey: groupRkey } : {}),
        meshes: [],
        activeTriangles: 0,
        culledTriangles: 0,
      };
      byKey.set(key, bucket);
    }

    bucket.meshes.push({
      name: draw.label ?? `${groupName}-${bucket.meshes.length}`,
      primitives: [draw.primitive],
    });
    bucket.activeTriangles += draw.activeTriangles;
    bucket.culledTriangles += draw.culledTriangles;
  }

  return Array.from(byKey.values());
}
