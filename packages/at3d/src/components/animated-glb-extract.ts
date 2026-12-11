/**
 * Pure, Node-testable `.glb` scene + reversible animation extractor for
 * `<At3dAnimatedModel>` (zero `@use-gpu/workbench` / WebGPU / WASM runtime
 * imports).
 */

import type { CPUGeometry } from '@use-gpu/core';
import type { Material, Node as GltfNode, Primitive as GltfPrimitive } from '@gltf-transform/core';

import { Primitive as GltfTransformPrimitive } from '@gltf-transform/core';

import {
  clipToUseGpuAnimateProps,
  createAnimatedGlbIO,
  decodeDocumentAnimations,
} from '../animation';
import type {
  LoweredClipAnimateProps,
  ReversibleAnimationClip,
  Vec4,
} from '../animation';
import type { Vec3 } from '../types';

export type ExtractedGlbMaterial = {
  albedo: Vec4;
  roughness: number;
  metalness: number;
  emissive: Vec3;
  doubleSided: boolean;
  alphaMode: 'OPAQUE' | 'MASK' | 'BLEND';
};

export type ExtractedGlbPrimitive = {
  geometry: CPUGeometry;
  hasNormals: boolean;
  materialName: string;
  material: ExtractedGlbMaterial;
};

export type ExtractedGlbNode = {
  id: string;
  name: string;
  translation: Vec3;
  rotation: Vec4;
  scale: Vec3;
  meshPrimitives: ExtractedGlbPrimitive[];
  children: ExtractedGlbNode[];
};

export type ExtractedAnimatedGlbScene = {
  name: string;
  nodes: ExtractedGlbNode[];
  nodeCount: number;
  primitiveCount: number;
  clips: ReversibleAnimationClip[];
  loweredClips: LoweredClipAnimateProps[];
};

const MAX_UINT16_INDEX = 65534;

function extractPrimitiveGeometry(
  prim: GltfPrimitive,
): { geometry: CPUGeometry; hasNormals: boolean } | null {
  // Only triangle-list primitives are supported in Use.GPU FaceLayer/Mesh.
  if (prim.getMode() !== GltfTransformPrimitive.Mode.TRIANGLES) {
    return null;
  }

  const posAccessor = prim.getAttribute('POSITION');
  if (!posAccessor) return null;

  const vertexCount = posAccessor.getCount();
  if (vertexCount === 0) return null;

  const positions = new Float32Array(vertexCount * 4);
  const tmp: number[] = [];
  for (let i = 0; i < vertexCount; i++) {
    posAccessor.getElement(i, tmp);
    const o = i * 4;
    positions[o] = tmp[0] ?? 0;
    positions[o + 1] = tmp[1] ?? 0;
    positions[o + 2] = tmp[2] ?? 0;
    positions[o + 3] = 1;
  }

  const attributes: CPUGeometry['attributes'] = { positions };
  const formats: CPUGeometry['formats'] = { positions: 'vec4<f32>' };

  const normAccessor = prim.getAttribute('NORMAL');
  let hasNormals = false;
  if (normAccessor && normAccessor.getCount() === vertexCount) {
    const normals = new Float32Array(vertexCount * 4);
    for (let i = 0; i < vertexCount; i++) {
      normAccessor.getElement(i, tmp);
      const o = i * 4;
      normals[o] = tmp[0] ?? 0;
      normals[o + 1] = tmp[1] ?? 0;
      normals[o + 2] = tmp[2] ?? 1;
      normals[o + 3] = 0;
    }
    attributes.normals = normals;
    formats.normals = 'vec4<f32>';
    hasNormals = true;
  }

  const uvAccessor = prim.getAttribute('TEXCOORD_0');
  if (uvAccessor && uvAccessor.getCount() === vertexCount) {
    const uvs = new Float32Array(vertexCount * 4);
    for (let i = 0; i < vertexCount; i++) {
      uvAccessor.getElement(i, tmp);
      const o = i * 4;
      uvs[o] = tmp[0] ?? 0;
      uvs[o + 1] = tmp[1] ?? 0;
      uvs[o + 2] = 0;
      uvs[o + 3] = 0;
    }
    attributes.uvs = uvs;
    formats.uvs = 'vec4<f32>';
  }

  const colorAccessor = prim.getAttribute('COLOR_0');
  if (colorAccessor && colorAccessor.getCount() === vertexCount) {
    const elemSize = colorAccessor.getElementSize();
    const colors = new Float32Array(vertexCount * 4);
    for (let i = 0; i < vertexCount; i++) {
      colorAccessor.getElement(i, tmp);
      const o = i * 4;
      colors[o] = tmp[0] ?? 1;
      colors[o + 1] = tmp[1] ?? 1;
      colors[o + 2] = tmp[2] ?? 1;
      colors[o + 3] = elemSize >= 4 ? (tmp[3] ?? 1) : 1;
    }
    attributes.colors = colors;
    formats.colors = 'vec4<f32>';
  }

  const indicesAccessor = prim.getIndices();
  let count = vertexCount;
  if (indicesAccessor && indicesAccessor.getCount() > 0) {
    const indexCount = indicesAccessor.getCount();
    let maxIdx = 0;
    for (let i = 0; i < indexCount; i++) {
      const v = indicesAccessor.getScalar(i);
      if (v > maxIdx) maxIdx = v;
    }

    if (maxIdx <= MAX_UINT16_INDEX) {
      const indices = new Uint16Array(indexCount);
      for (let i = 0; i < indexCount; i++) {
        indices[i] = indicesAccessor.getScalar(i);
      }
      attributes.indices = indices;
      formats.indices = 'u16';
    } else {
      const indices = new Uint32Array(indexCount);
      for (let i = 0; i < indexCount; i++) {
        indices[i] = indicesAccessor.getScalar(i);
      }
      attributes.indices = indices;
      formats.indices = 'u32';
    }
    count = indexCount;
  }

  return {
    geometry: { count, attributes, formats },
    hasNormals,
  };
}

function extractMaterial(mat: Material | null): {
  materialName: string;
  material: ExtractedGlbMaterial;
} {
  if (!mat) {
    return {
      materialName: '',
      material: {
        albedo: [1, 1, 1, 1],
        roughness: 0.5,
        metalness: 0.0,
        emissive: [0, 0, 0],
        doubleSided: false,
        alphaMode: 'OPAQUE',
      },
    };
  }

  const baseColor = mat.getBaseColorFactor();
  const emissive = mat.getEmissiveFactor();
  return {
    materialName: mat.getName(),
    material: {
      albedo: [baseColor[0], baseColor[1], baseColor[2], baseColor[3]],
      roughness: mat.getRoughnessFactor(),
      metalness: mat.getMetallicFactor(),
      emissive: [emissive[0], emissive[1], emissive[2]],
      doubleSided: mat.getDoubleSided(),
      alphaMode: mat.getAlphaMode(),
    },
  };
}

/**
 * Pure, Node-testable extractor that parses a binary `.glb` with
 * `KHR_animation_pointer` enabled, decodes reversible animation clips into
 * Use.GPU `<Animate>` prop bundles, and walks the default glTF scene hierarchy
 * into Use.GPU-ready `CPUGeometry` + PBR material descriptors.
 */
export async function extractAnimatedGlbScene(
  bytes: Uint8Array,
): Promise<ExtractedAnimatedGlbScene> {
  const io = createAnimatedGlbIO();
  const doc = await io.readBinary(bytes);

  const clips = decodeDocumentAnimations(doc);
  const loweredClips = clips.map(clipToUseGpuAnimateProps);

  const root = doc.getRoot();
  const activeScene = root.getDefaultScene() ?? root.listScenes()[0] ?? null;
  const rootNodes = activeScene
    ? activeScene.listChildren()
    : root.listNodes().filter((n) => n.getParentNode() === null);

  let nodeCount = 0;
  let primitiveCount = 0;

  const walkNode = (gltfNode: GltfNode, pathId: string): ExtractedGlbNode => {
    nodeCount++;
    const name = gltfNode.getName();
    const t = gltfNode.getTranslation();
    const r = gltfNode.getRotation();
    const s = gltfNode.getScale();

    const meshPrimitives: ExtractedGlbPrimitive[] = [];
    const mesh = gltfNode.getMesh();
    if (mesh) {
      for (const prim of mesh.listPrimitives()) {
        const geomInfo = extractPrimitiveGeometry(prim);
        if (!geomInfo) continue;
        const { materialName, material } = extractMaterial(prim.getMaterial());
        meshPrimitives.push({
          geometry: geomInfo.geometry,
          hasNormals: geomInfo.hasNormals,
          materialName,
          material,
        });
        primitiveCount++;
      }
    }

    const children = gltfNode
      .listChildren()
      .map((child, idx) => walkNode(child, `${pathId}.${idx}`));

    return {
      id: `node:${pathId}:${name || 'unnamed'}`,
      name,
      translation: [t[0], t[1], t[2]],
      rotation: [r[0], r[1], r[2], r[3]],
      scale: [s[0], s[1], s[2]],
      meshPrimitives,
      children,
    };
  };

  const nodes = rootNodes.map((node, idx) => walkNode(node, String(idx)));

  return {
    name: activeScene?.getName() || 'Scene',
    nodes,
    nodeCount,
    primitiveCount,
    clips,
    loweredClips,
  };
}
