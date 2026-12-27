/**
 * Geometry-to-GLB 2.0 builder powered by `@gltf-transform/core` and
 * `@gltf-transform/functions`.
 *
 * Accepts procedural CPU meshes as well as stride-4 WebGPU compute readbacks
 * (`vec4<f32>` positions/normals/UVs, triangle strips, and Use.GPU spacer
 * triangles where `segment == 0`), emitting standards-compliant binary glTF 2.0
 * (`.glb`) ready for both `@use-gpu/gltf` and `app.at3d.model` blobs.
 */

import { Accessor, Document, Logger, Primitive, VertexLayout, WebIO } from "@gltf-transform/core";
import type { Material, Transform } from "@gltf-transform/core";
import { dedup, getBounds, prune, weld } from "@gltf-transform/functions";

import { consumeMeshes } from "./mesh-source";
import { normalizeFiniteNumber } from "./numeric";
import type { At3dModelMetadata, Vec3 } from "./types";

export type CapturedMaterial = {
  name?: string;
  baseColorFactor?: [number, number, number, number];
  metallicFactor?: number;
  roughnessFactor?: number;
  emissiveFactor?: [number, number, number];
  alphaMode?: "OPAQUE" | "MASK" | "BLEND";
  alphaCutoff?: number;
  doubleSided?: boolean;
};

export type CapturedTopology = "triangle-list" | "triangle-strip";

export type CapturedPrimitive = {
  /** Vertex positions as tightly packed `vec3` or WebGPU stride-4 `vec4`. */
  positions: Float32Array;
  /** Optional explicit vertex count (used to auto-infer stride-3 vs stride-4 buffers). */
  vertexCount?: number;
  /** Explicit position float stride (`3` for vec3, `4` for WebGPU vec4). */
  positionStride?: 3 | 4;
  /** Alias for `positionStride`. */
  positionComponents?: 3 | 4;
  /** Optional vertex normals (`vec3` or WebGPU stride-4 `vec4`). */
  normals?: Float32Array;
  normalStride?: 3 | 4;
  /** Optional vertex tangents (`vec4`, xyz + handedness w). */
  tangents?: Float32Array;
  /** Optional texture coordinates (`vec2` or WebGPU stride-4 `vec4`). */
  uvs?: Float32Array;
  uvStride?: 2 | 4;
  /** Optional vertex colors (`vec3` RGB or `vec4` RGBA). */
  colors?: Float32Array;
  colorStride?: 3 | 4;
  /** Optional triangle or strip index buffer. */
  indices?: Uint16Array | Uint32Array;
  /** Primitive assembly topology (defaults to `'triangle-list'`). */
  topology?: CapturedTopology;
  /** Optional PBR metallic-roughness material parameters. */
  material?: CapturedMaterial;
};

export type CapturedMesh = {
  name?: string;
  primitives: CapturedPrimitive[];
  translation?: Vec3;
  /** Node rotation quaternion `[x, y, z, w]`. */
  rotation?: [number, number, number, number];
  scale?: Vec3;
};

/** Ordered pieces, including arrays, sync generators and async generators. */
export type CapturedMeshSource = Iterable<CapturedMesh> | AsyncIterable<CapturedMesh>;

export type GlbOptimizeOptions = {
  /** Merge duplicate vertices and index geometry (`@gltf-transform/functions` `weld`). */
  weld?: boolean;
  /** Deduplicate identical accessors and materials (`@gltf-transform/functions` `dedup`). */
  dedup?: boolean;
  /** Remove unreferenced resources (`@gltf-transform/functions` `prune`). */
  prune?: boolean;
};

export type BuildGlbOptions = {
  name?: string;
  generator?: string;
  /** Stop reading meshes and reject with the abort reason. Pass this to producer I/O too. */
  signal?: AbortSignal;
  /**
   * Skip zero-area / collinear / all-zero spacer triangles (such as Use.GPU
   * `segment == 0` strip spacers). Defaults to `true`.
   */
  cullDegenerate?: boolean;
  /**
   * Run `@gltf-transform/functions` optimization passes.
   * - `undefined`: lightweight `dedup` + `prune` (no vertex welding)
   * - `false`: skip all optimization passes
   * - `true`: `weld` + `dedup` + `prune`
   * - object: opt into individual passes (`{ weld?, dedup?, prune? }`)
   */
  optimize?: boolean | GlbOptimizeOptions;
  /** Optional decimal precision for `metadata.boundingBox`. */
  maxDecimals?: number;
  /**
   * Vertex buffer view layout. Defaults to `'separate'` (one bufferView per
   * attribute) so generated GLBs load directly in `@use-gpu/gltf` `<GLTFData>`
   * without requiring interleaved `byteStride` support.
   */
  vertexLayout?: "separate" | "interleaved";
};

export type BuiltGlbResult = {
  glb: Uint8Array;
  document: Document;
  metadata: At3dModelMetadata;
  bounds: { min: Vec3; max: Vec3 };
};

/** Squared double-area threshold below which a triangle is treated as degenerate. */
const DEGENERATE_AREA2_SQ_EPS = 1e-18;

/** Maximum index allowed in a glTF 2.0 `UNSIGNED_SHORT` index buffer (`0xFFFF` is reserved). */
const MAX_UINT16_GLTF_INDEX = 65534;

type NormalizedPrimitiveGeometry = {
  positions: Float32Array<ArrayBuffer>;
  normals?: Float32Array<ArrayBuffer>;
  tangents?: Float32Array<ArrayBuffer>;
  uvs?: Float32Array<ArrayBuffer>;
  colors?: Float32Array<ArrayBuffer>;
  colorComponents?: 3 | 4;
  indices?: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>;
};

function resolvePositionLayout(prim: CapturedPrimitive): { stride: 3 | 4; vertexCount: number } {
  const posLen = prim.positions.length;
  if (posLen === 0) {
    return { stride: prim.positionStride ?? prim.positionComponents ?? 3, vertexCount: 0 };
  }

  const explicitStride = prim.positionStride ?? prim.positionComponents;
  if (explicitStride !== undefined) {
    if (posLen % explicitStride !== 0) {
      throw new RangeError(
        `positions length (${posLen}) is not divisible by positionStride (${explicitStride})`,
      );
    }
    const vertexCount = posLen / explicitStride;
    if (prim.vertexCount !== undefined && prim.vertexCount !== vertexCount) {
      throw new RangeError(
        `vertexCount (${prim.vertexCount}) does not match positions length (${posLen}) with stride ${explicitStride}`,
      );
    }
    return { stride: explicitStride, vertexCount };
  }

  if (prim.vertexCount !== undefined) {
    if (prim.vertexCount <= 0) {
      throw new RangeError(`vertexCount must be positive, got ${prim.vertexCount}`);
    }
    if (posLen === prim.vertexCount * 3) return { stride: 3, vertexCount: prim.vertexCount };
    if (posLen === prim.vertexCount * 4) return { stride: 4, vertexCount: prim.vertexCount };
    throw new RangeError(
      `positions length (${posLen}) does not match vertexCount (${prim.vertexCount}) with stride 3 or 4`,
    );
  }

  const div3 = posLen % 3 === 0;
  const div4 = posLen % 4 === 0;
  if (div3 && !div4) return { stride: 3, vertexCount: posLen / 3 };
  if (div4 && !div3) return { stride: 4, vertexCount: posLen / 4 };
  if (!div3 && !div4) {
    throw new RangeError(`positions length (${posLen}) must be a multiple of 3 or 4`);
  }

  // Divisible by 12: disambiguate using sibling attributes, indices, or non-indexed triangle count.
  const vc3 = posLen / 3;
  const vc4 = posLen / 4;

  if (prim.tangents && prim.tangents.length > 0) {
    if (prim.tangents.length === vc4 * 4) return { stride: 4, vertexCount: vc4 };
    if (prim.tangents.length === vc3 * 4) return { stride: 3, vertexCount: vc3 };
  }

  if (prim.indices && prim.indices.length > 0) {
    let maxIdx = 0;
    for (let i = 0; i < prim.indices.length; i++) {
      if (prim.indices[i] > maxIdx) maxIdx = prim.indices[i];
    }
    if (maxIdx >= vc4) return { stride: 3, vertexCount: vc3 };
  }

  if (prim.uvs && prim.uvs.length > 0 && prim.uvStride === undefined) {
    if (prim.uvs.length === vc3 * 2) return { stride: 3, vertexCount: vc3 };
    if (prim.uvs.length === vc4 * 2) return { stride: 4, vertexCount: vc4 };
  }

  if (prim.normals && prim.normals.length > 0 && prim.normalStride !== undefined) {
    const nvc = prim.normals.length / prim.normalStride;
    if (nvc === vc4) return { stride: 4, vertexCount: vc4 };
    if (nvc === vc3) return { stride: 3, vertexCount: vc3 };
  }

  if (!prim.indices && (prim.topology ?? "triangle-list") === "triangle-list") {
    if (vc3 % 3 !== 0 && vc4 % 3 === 0) return { stride: 4, vertexCount: vc4 };
  }

  return { stride: 3, vertexCount: vc3 };
}

function extractVec3(
  src: Float32Array,
  vertexCount: number,
  stride: 3 | 4,
): Float32Array<ArrayBuffer> {
  if (stride === 3) {
    return new Float32Array(src);
  }
  const out = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i++) {
    const s = i * 4;
    const d = i * 3;
    out[d] = src[s];
    out[d + 1] = src[s + 1];
    out[d + 2] = src[s + 2];
  }
  return out;
}

function extractNormalizedNormals(
  src: Float32Array,
  vertexCount: number,
  explicitStride?: 3 | 4,
): Float32Array<ArrayBuffer> {
  const stride = explicitStride ?? inferStride(src.length, vertexCount, [3, 4] as const, "normals");
  const out = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i++) {
    const s = i * stride;
    const d = i * 3;
    const x = src[s];
    const y = src[s + 1];
    const z = src[s + 2];
    const lenSq = x * x + y * y + z * z;
    if (lenSq > 0 && Number.isFinite(lenSq)) {
      const invLen = 1 / Math.sqrt(lenSq);
      out[d] = x * invLen;
      out[d + 1] = y * invLen;
      out[d + 2] = z * invLen;
    }
  }
  return out;
}

function extractNormalizedTangents(
  src: Float32Array,
  vertexCount: number,
): Float32Array<ArrayBuffer> {
  if (src.length !== vertexCount * 4) {
    throw new RangeError(
      `tangents length (${src.length}) must equal vertexCount * 4 (${vertexCount * 4})`,
    );
  }
  const out = new Float32Array(vertexCount * 4);
  for (let i = 0; i < vertexCount; i++) {
    const o = i * 4;
    const x = src[o];
    const y = src[o + 1];
    const z = src[o + 2];
    const w = src[o + 3];
    const lenSq = x * x + y * y + z * z;
    if (lenSq > 0 && Number.isFinite(lenSq)) {
      const invLen = 1 / Math.sqrt(lenSq);
      out[o] = x * invLen;
      out[o + 1] = y * invLen;
      out[o + 2] = z * invLen;
    }
    out[o + 3] = w < 0 ? -1 : 1;
  }
  return out;
}

function extractVec2(
  src: Float32Array,
  vertexCount: number,
  explicitStride?: 2 | 4,
): Float32Array<ArrayBuffer> {
  const stride = explicitStride ?? inferStride(src.length, vertexCount, [2, 4] as const, "uvs");
  if (stride === 2) {
    return new Float32Array(src);
  }
  const out = new Float32Array(vertexCount * 2);
  for (let i = 0; i < vertexCount; i++) {
    const s = i * 4;
    const d = i * 2;
    out[d] = src[s];
    out[d + 1] = src[s + 1];
  }
  return out;
}

function extractColors(
  src: Float32Array,
  vertexCount: number,
  explicitStride?: 3 | 4,
): { data: Float32Array<ArrayBuffer>; components: 3 | 4 } {
  const stride = explicitStride ?? inferStride(src.length, vertexCount, [3, 4] as const, "colors");
  return { data: new Float32Array(src), components: stride };
}

function inferStride<S extends number>(
  length: number,
  vertexCount: number,
  allowed: readonly S[],
  label: string,
): S {
  for (const s of allowed) {
    if (length === vertexCount * s) return s;
  }
  throw new RangeError(
    `${label} length (${length}) does not match vertexCount (${vertexCount}) for strides [${allowed.join(", ")}]`,
  );
}

function isDegenerateTriangle(
  positions: Float32Array,
  i0: number,
  i1: number,
  i2: number,
): boolean {
  if (i0 === i1 || i1 === i2 || i0 === i2) return true;

  const o0 = i0 * 3;
  const o1 = i1 * 3;
  const o2 = i2 * 3;

  const x0 = positions[o0];
  const y0 = positions[o0 + 1];
  const z0 = positions[o0 + 2];
  const x1 = positions[o1];
  const y1 = positions[o1 + 1];
  const z1 = positions[o1 + 2];
  const x2 = positions[o2];
  const y2 = positions[o2 + 1];
  const z2 = positions[o2 + 2];

  if (
    !Number.isFinite(x0) ||
    !Number.isFinite(y0) ||
    !Number.isFinite(z0) ||
    !Number.isFinite(x1) ||
    !Number.isFinite(y1) ||
    !Number.isFinite(z1) ||
    !Number.isFinite(x2) ||
    !Number.isFinite(y2) ||
    !Number.isFinite(z2)
  ) {
    return true;
  }

  const e1x = x1 - x0;
  const e1y = y1 - y0;
  const e1z = z1 - z0;
  const e2x = x2 - x0;
  const e2y = y2 - y0;
  const e2z = z2 - z0;

  const cx = e1y * e2z - e1z * e2y;
  const cy = e1z * e2x - e1x * e2z;
  const cz = e1x * e2y - e1y * e2x;

  return cx * cx + cy * cy + cz * cz <= DEGENERATE_AREA2_SQ_EPS;
}

function packIndices(
  raw: number[],
  maxVertexIndex: number,
): Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer> {
  return maxVertexIndex <= MAX_UINT16_GLTF_INDEX ? new Uint16Array(raw) : new Uint32Array(raw);
}

function compactAttribute(
  src: Float32Array,
  components: number,
  remapOrder: number[],
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(remapOrder.length * components);
  for (let newIdx = 0; newIdx < remapOrder.length; newIdx++) {
    const oldOffset = remapOrder[newIdx] * components;
    const newOffset = newIdx * components;
    for (let c = 0; c < components; c++) {
      out[newOffset + c] = src[oldOffset + c];
    }
  }
  return out;
}

export function normalizePrimitive(
  prim: CapturedPrimitive,
  cullDegenerate: boolean,
): NormalizedPrimitiveGeometry | null {
  const { stride, vertexCount } = resolvePositionLayout(prim);
  if (vertexCount === 0) return null;

  const positions = extractVec3(prim.positions, vertexCount, stride);
  const normals = prim.normals
    ? extractNormalizedNormals(prim.normals, vertexCount, prim.normalStride)
    : undefined;
  const tangents = prim.tangents
    ? extractNormalizedTangents(prim.tangents, vertexCount)
    : undefined;
  const uvs = prim.uvs ? extractVec2(prim.uvs, vertexCount, prim.uvStride) : undefined;
  const colorInfo = prim.colors
    ? extractColors(prim.colors, vertexCount, prim.colorStride)
    : undefined;

  const topology = prim.topology ?? "triangle-list";

  // Validate explicit index bounds up front.
  if (prim.indices) {
    for (let i = 0; i < prim.indices.length; i++) {
      if (prim.indices[i] >= vertexCount) {
        throw new RangeError(
          `Index ${prim.indices[i]} at position ${i} is out of bounds for vertexCount ${vertexCount}`,
        );
      }
    }
  }

  // Case 1: Indexed or triangle-strip geometry -> always emits indexed triangle-list.
  if (topology === "triangle-strip" || prim.indices) {
    const triIndices: number[] = [];

    if (topology === "triangle-strip") {
      const stripLen = prim.indices ? prim.indices.length : vertexCount;
      for (let i = 0; i + 2 < stripLen; i++) {
        const a = prim.indices ? prim.indices[i] : i;
        const b = prim.indices ? prim.indices[i + 1] : i + 1;
        const c = prim.indices ? prim.indices[i + 2] : i + 2;
        const i0 = i % 2 === 0 ? a : b;
        const i1 = i % 2 === 0 ? b : a;
        const i2 = c;
        if (!cullDegenerate || !isDegenerateTriangle(positions, i0, i1, i2)) {
          triIndices.push(i0, i1, i2);
        }
      }
    } else {
      const srcIndices = prim.indices!;
      const triCount = Math.floor(srcIndices.length / 3);
      for (let t = 0; t < triCount; t++) {
        const i0 = srcIndices[t * 3];
        const i1 = srcIndices[t * 3 + 1];
        const i2 = srcIndices[t * 3 + 2];
        if (!cullDegenerate || !isDegenerateTriangle(positions, i0, i1, i2)) {
          triIndices.push(i0, i1, i2);
        }
      }
    }

    if (triIndices.length === 0) return null;

    // Compact vertices to only those referenced by surviving triangles so culled
    // spacer vertices do not pollute bounds or vertex counts.
    const oldToNew = new Int32Array(vertexCount).fill(-1);
    const remapOrder: number[] = [];
    const remappedIndices = Array.from<number>({ length: triIndices.length });

    for (let i = 0; i < triIndices.length; i++) {
      const oldIdx = triIndices[i];
      let newIdx = oldToNew[oldIdx];
      if (newIdx === -1) {
        newIdx = remapOrder.length;
        oldToNew[oldIdx] = newIdx;
        remapOrder.push(oldIdx);
      }
      remappedIndices[i] = newIdx;
    }

    const needsCompaction = remapOrder.length !== vertexCount;
    const outPositions = needsCompaction ? compactAttribute(positions, 3, remapOrder) : positions;
    const outNormals =
      normals && needsCompaction ? compactAttribute(normals, 3, remapOrder) : normals;
    const outTangents =
      tangents && needsCompaction ? compactAttribute(tangents, 4, remapOrder) : tangents;
    const outUvs = uvs && needsCompaction ? compactAttribute(uvs, 2, remapOrder) : uvs;
    const outColors =
      colorInfo && needsCompaction
        ? compactAttribute(colorInfo.data, colorInfo.components, remapOrder)
        : colorInfo?.data;

    const finalIndices = needsCompaction
      ? packIndices(remappedIndices, remapOrder.length - 1)
      : packIndices(triIndices, vertexCount - 1);

    return {
      positions: outPositions,
      normals: outNormals,
      tangents: outTangents,
      uvs: outUvs,
      colors: outColors,
      colorComponents: colorInfo?.components,
      indices: finalIndices,
    };
  }

  // Case 2: Non-indexed triangle-list.
  const triCount = Math.floor(vertexCount / 3);
  if (triCount === 0) return null;

  const keptVertices: number[] = [];
  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const i1 = i0 + 1;
    const i2 = i0 + 2;
    if (!cullDegenerate || !isDegenerateTriangle(positions, i0, i1, i2)) {
      keptVertices.push(i0, i1, i2);
    }
  }

  if (keptVertices.length === 0) return null;

  if (keptVertices.length === vertexCount) {
    return {
      positions,
      normals,
      tangents,
      uvs,
      colors: colorInfo?.data,
      colorComponents: colorInfo?.components,
    };
  }

  return {
    positions: compactAttribute(positions, 3, keptVertices),
    normals: normals ? compactAttribute(normals, 3, keptVertices) : undefined,
    tangents: tangents ? compactAttribute(tangents, 4, keptVertices) : undefined,
    uvs: uvs ? compactAttribute(uvs, 2, keptVertices) : undefined,
    colors: colorInfo
      ? compactAttribute(colorInfo.data, colorInfo.components, keptVertices)
      : undefined,
    colorComponents: colorInfo?.components,
  };
}

function createGltfMaterial(document: Document, mat: CapturedMaterial): Material {
  const gltfMat = document.createMaterial(mat.name ?? "");
  if (mat.baseColorFactor) gltfMat.setBaseColorFactor(mat.baseColorFactor);
  if (mat.metallicFactor !== undefined) gltfMat.setMetallicFactor(mat.metallicFactor);
  if (mat.roughnessFactor !== undefined) gltfMat.setRoughnessFactor(mat.roughnessFactor);
  if (mat.emissiveFactor) gltfMat.setEmissiveFactor(mat.emissiveFactor);
  if (mat.alphaMode) gltfMat.setAlphaMode(mat.alphaMode);
  if (mat.alphaCutoff !== undefined) gltfMat.setAlphaCutoff(mat.alphaCutoff);
  if (mat.doubleSided !== undefined) gltfMat.setDoubleSided(mat.doubleSided);
  return gltfMat;
}

export function normalizeQuaternion(
  q: [number, number, number, number],
): [number, number, number, number] {
  const lenSq = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
  if (lenSq <= 0 || !Number.isFinite(lenSq)) return [0, 0, 0, 1];
  const inv = 1 / Math.sqrt(lenSq);
  return [q[0] * inv, q[1] * inv, q[2] * inv, q[3] * inv];
}

function resolveOptimizeTransforms(optimize: BuildGlbOptions["optimize"]): Transform[] {
  if (optimize === false) return [];

  const opts: GlbOptimizeOptions =
    optimize === undefined
      ? { dedup: true, prune: true, weld: false }
      : optimize === true
        ? { weld: true, dedup: true, prune: true }
        : optimize;

  const transforms: Transform[] = [];
  if (opts.weld) transforms.push(weld());
  if (opts.dedup) transforms.push(dedup());
  if (opts.prune) transforms.push(prune({ keepAttributes: true }));
  return transforms;
}

/**
 * Build a binary glTF 2.0 (`.glb`) asset and `app.at3d.model` metadata from
 * captured CPU or WebGPU mesh buffers. Each mesh is consumed before pulling
 * the next one; optimization and serialization run once after the last piece.
 */
export async function buildGlb(
  meshes: CapturedMeshSource,
  options?: BuildGlbOptions,
): Promise<BuiltGlbResult> {
  const cullDegenerate = options?.cullDegenerate ?? true;
  const signal = options?.signal;

  const document = new Document();
  document.setLogger(new Logger(Logger.Verbosity.WARN));
  document.getRoot().getAsset().generator = options?.generator ?? "@use-gpu/at3d";

  const buffer = document.createBuffer();
  const scene = document.createScene(options?.name ?? "Scene");
  document.getRoot().setDefaultScene(scene);

  const addMesh = (capturedMesh: CapturedMesh) => {
    const gltfMesh = document.createMesh(capturedMesh.name ?? "");
    let primitiveCount = 0;

    for (const capturedPrim of capturedMesh.primitives) {
      const geom = normalizePrimitive(capturedPrim, cullDegenerate);
      if (!geom) continue;

      const gltfPrim = document.createPrimitive();
      gltfPrim.setMode(Primitive.Mode.TRIANGLES);

      const posAccessor = document
        .createAccessor()
        .setType(Accessor.Type.VEC3)
        .setArray(geom.positions)
        .setBuffer(buffer);
      gltfPrim.setAttribute("POSITION", posAccessor);

      if (geom.normals) {
        const normAccessor = document
          .createAccessor()
          .setType(Accessor.Type.VEC3)
          .setArray(geom.normals)
          .setBuffer(buffer);
        gltfPrim.setAttribute("NORMAL", normAccessor);
      }

      if (geom.tangents) {
        const tanAccessor = document
          .createAccessor()
          .setType(Accessor.Type.VEC4)
          .setArray(geom.tangents)
          .setBuffer(buffer);
        gltfPrim.setAttribute("TANGENT", tanAccessor);
      }

      if (geom.uvs) {
        const uvAccessor = document
          .createAccessor()
          .setType(Accessor.Type.VEC2)
          .setArray(geom.uvs)
          .setBuffer(buffer);
        gltfPrim.setAttribute("TEXCOORD_0", uvAccessor);
      }

      if (geom.colors && geom.colorComponents) {
        const colorAccessor = document
          .createAccessor()
          .setType(geom.colorComponents === 4 ? Accessor.Type.VEC4 : Accessor.Type.VEC3)
          .setArray(geom.colors)
          .setBuffer(buffer);
        gltfPrim.setAttribute("COLOR_0", colorAccessor);
      }

      if (geom.indices) {
        const idxAccessor = document
          .createAccessor()
          .setType(Accessor.Type.SCALAR)
          .setArray(geom.indices)
          .setBuffer(buffer);
        gltfPrim.setIndices(idxAccessor);
      }

      if (capturedPrim.material) {
        gltfPrim.setMaterial(createGltfMaterial(document, capturedPrim.material));
      }

      gltfMesh.addPrimitive(gltfPrim);
      primitiveCount++;
    }

    if (primitiveCount === 0) {
      gltfMesh.dispose();
      return;
    }

    const node = document.createNode(capturedMesh.name ?? "").setMesh(gltfMesh);
    if (capturedMesh.translation) node.setTranslation(capturedMesh.translation);
    if (capturedMesh.rotation) node.setRotation(normalizeQuaternion(capturedMesh.rotation));
    if (capturedMesh.scale) node.setScale(capturedMesh.scale);
    scene.addChild(node);
  };

  await consumeMeshes(meshes, addMesh, signal);
  signal?.throwIfAborted();
  const transforms = resolveOptimizeTransforms(options?.optimize);
  if (transforms.length > 0) {
    await document.transform(...transforms);
    signal?.throwIfAborted();
  }

  // Compute accurate post-transform statistics & world-space bounding box.
  let vertexCount = 0;
  let triangleCount = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute("POSITION");
      if (!pos) continue;
      vertexCount += pos.getCount();
      const idx = prim.getIndices();
      const elementCount = idx ? idx.getCount() : pos.getCount();
      triangleCount += Math.floor(elementCount / 3);
    }
  }

  const activeScene = document.getRoot().getDefaultScene() ?? document.getRoot().listScenes()[0];
  let min: Vec3 = [0, 0, 0];
  let max: Vec3 = [0, 0, 0];
  if (activeScene && vertexCount > 0) {
    const bbox = getBounds(activeScene);
    if (bbox.min.every((v) => Number.isFinite(v)) && bbox.max.every((v) => Number.isFinite(v))) {
      min = [
        normalizeFiniteNumber(bbox.min[0]),
        normalizeFiniteNumber(bbox.min[1]),
        normalizeFiniteNumber(bbox.min[2]),
      ];
      max = [
        normalizeFiniteNumber(bbox.max[0]),
        normalizeFiniteNumber(bbox.max[1]),
        normalizeFiniteNumber(bbox.max[2]),
      ];
    }
  }

  const roundOpts =
    options?.maxDecimals !== undefined ? { maxDecimals: options.maxDecimals } : undefined;
  const boundingBox = {
    x: normalizeFiniteNumber(max[0] - min[0], roundOpts),
    y: normalizeFiniteNumber(max[1] - min[1], roundOpts),
    z: normalizeFiniteNumber(max[2] - min[2], roundOpts),
  };

  const materialCount = document.getRoot().listMaterials().length;

  const metadata: At3dModelMetadata = {
    vertexCount,
    triangleCount,
    polyCount: triangleCount,
    materialCount,
    boundingBox,
  };

  const io = new WebIO().setVertexLayout(
    options?.vertexLayout === "interleaved" ? VertexLayout.INTERLEAVED : VertexLayout.SEPARATE,
  );
  const glb = await io.writeBinary(document);
  signal?.throwIfAborted();

  return {
    glb,
    document,
    metadata,
    bounds: { min, max },
  };
}

/**
 * Decode a binary `.glb` buffer back into a `@gltf-transform/core` `Document`.
 */
export async function readGlbDocument(bytes: Uint8Array): Promise<Document> {
  const io = new WebIO();
  return io.readBinary(bytes);
}
