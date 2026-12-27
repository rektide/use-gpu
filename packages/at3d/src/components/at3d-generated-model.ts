import type { CPUGeometry } from "@use-gpu/core";
import { useForceUpdate } from "@use-gpu/frame";
import type { LC } from "@use-gpu/live";
import { keyed, memo, useOne, useResource, useVersion } from "@use-gpu/live";

import type { CapturedMesh, CapturedMeshSource } from "../glb";
import { normalizePrimitive, normalizeQuaternion } from "../glb";
import { consumeMeshes } from "../mesh-source";
import type { ExtractedGlbNode } from "./animated-glb-extract";
import { AnimatedGlbNodeView } from "./at3d-animated-model";

export type At3dGeneratedModelProps = {
  /** Stable iterable or generator factory. Changing identity replaces all pieces. */
  source: CapturedMeshSource | ((signal: AbortSignal) => CapturedMeshSource);
  /** Keep already rendered pieces on failure. Without a handler the render throws. */
  onError?: (error: Error) => void;
};

function vec4(data: Float32Array, stride: number, w: number): Float32Array {
  if (stride === 4) return data;
  const out = new Float32Array((data.length / stride) * 4);
  for (let i = 0, j = 0; i < data.length; i += stride, j += 4) {
    out[j] = data[i];
    out[j + 1] = data[i + 1];
    if (stride === 3) out[j + 2] = data[i + 2];
    out[j + 3] = w;
  }
  return out;
}

// Use the exporter's topology, stride, and degenerate handling, then go directly
// to the same padded CPU geometry and PBR node view used by At3dAnimatedModel.
function toNode(mesh: CapturedMesh, id: string): ExtractedGlbNode | null {
  const meshPrimitives: ExtractedGlbNode["meshPrimitives"] = [];
  for (const prim of mesh.primitives) {
    const geom = normalizePrimitive(prim, true);
    if (!geom) continue;
    const { positions, normals, tangents, uvs, colors, indices } = geom;
    const attributes: CPUGeometry["attributes"] = { positions: vec4(positions, 3, 1) };
    if (normals) attributes.normals = vec4(normals, 3, 0);
    if (tangents) attributes.tangents = tangents;
    if (uvs) attributes.uvs = vec4(uvs, 2, 0);
    if (colors) attributes.colors = vec4(colors, geom.colorComponents!, 1);

    const formats: CPUGeometry["formats"] = {};
    for (const key in attributes) formats[key] = "vec4<f32>";
    if (indices) {
      attributes.indices = indices;
      formats.indices = indices instanceof Uint16Array ? "u16" : "u32";
    }

    const mat = prim.material;
    meshPrimitives.push({
      geometry: { attributes, formats, count: indices?.length ?? positions.length / 3 },
      hasNormals: !!normals,
      materialName: mat?.name ?? "",
      material: {
        albedo: mat?.baseColorFactor ? [...mat.baseColorFactor] : [1, 1, 1, 1],
        emissive: mat?.emissiveFactor ? [...mat.emissiveFactor] : [0, 0, 0],
        roughness: mat ? (mat.roughnessFactor ?? 1) : 0.5,
        metalness: mat ? (mat.metallicFactor ?? 1) : 0,
        doubleSided: mat?.doubleSided ?? false,
        alphaMode: mat?.alphaMode ?? "OPAQUE",
      },
    });
  }
  if (!meshPrimitives.length) return null;
  return {
    id,
    name: mesh.name ?? "",
    translation: mesh.translation ? [...mesh.translation] : [0, 0, 0],
    rotation: mesh.rotation ? normalizeQuaternion(mesh.rotation) : [0, 0, 0, 1],
    scale: mesh.scale ? [...mesh.scale] : [1, 1, 1],
    meshPrimitives,
    children: [],
  };
}

/** Progressively mount generated meshes under the current transform, without a GLB. */
export const At3dGeneratedModel: LC<At3dGeneratedModelProps> = memo(
  ({ source, onError }: At3dGeneratedModelProps) => {
    const version = useVersion(source);
    const [, refresh] = useForceUpdate();
    const { nodes, error } = useResource(
      (dispose) => {
        const controller = new AbortController();
        const { signal } = controller;
        dispose(() => controller.abort());
        const model: { nodes: ExtractedGlbNode[]; error?: Error } = { nodes: [] };

        // Coalesce bursts into one render. Even a generator that never waits for
        // I/O yields the main thread between batches of CPU work.
        let deadline = performance.now() + 8;
        let batch: Promise<void> | undefined;
        const publish = () => {
          batch ??= new Promise<void>((resolve) => {
            setTimeout(() => {
              batch = undefined;
              if (!signal.aborted) refresh();
              deadline = performance.now() + 8;
              resolve();
            }, 0);
          });
          if (performance.now() >= deadline) return batch;
        };

        const run = async () => {
          const meshes = typeof source === "function" ? source(signal) : source;
          await consumeMeshes(
            meshes,
            (mesh) => {
              const node = toNode(mesh, `${version}:${model.nodes.length}`);
              if (node) model.nodes.push(node);
              return publish();
            },
            signal,
          );
        };
        run().catch((cause) => {
          if (signal.aborted) return;
          model.error = cause instanceof Error ? cause : new Error(String(cause));
          void publish();
        });
        return model;
      },
      [source],
    );

    useOne(() => {
      if (error) onError?.(error);
    }, error);
    if (error && !onError) throw error;
    return nodes.map((node) =>
      keyed(AnimatedGlbNodeView, node.id, { node, lowered: null, paused: false, speed: 1 }),
    );
  },
  "At3dGeneratedModel",
);
