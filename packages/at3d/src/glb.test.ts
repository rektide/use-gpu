/// <reference types="@webgpu/types" />
import { describe, expect, it } from "vitest";
import { parseBinaryGLTF } from "../../gltf/src/parse";
import { buildGlb, readGlbDocument } from "./glb";
import type { CapturedMesh } from "./glb";

function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

describe("generated mesh sources", () => {
  function piece(name: string): CapturedMesh {
    return { name, primitives: [{ positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]) }] };
  }

  it("round-trips nested pieces in yield order, including TRS and reused buffers", async () => {
    async function* stairs(): AsyncGenerator<CapturedMesh> {
      const step = piece("step 1");
      yield step;
      step.primitives[0].positions[3] = 2;
      yield { ...step, name: "step 2", translation: [0, 1, 0] };
    }
    async function* plinth(): AsyncGenerator<CapturedMesh> {
      yield* [piece("base")];
      yield* stairs();
      yield { ...piece("rim"), translation: [5, 3, 0], rotation: [0, 0, 2, 0], scale: [2, 3, 1] };
    }

    const built = await buildGlb(plinth(), { optimize: false });
    expect(built.metadata.triangleCount).toBe(4);
    expect(built.bounds).toEqual({ min: [0, 0, 0], max: [5, 3, 0] });
    const doc = await readGlbDocument(built.glb);
    const nodes = doc.getRoot().getDefaultScene()!.listChildren();
    expect(nodes.map((node) => node.getName())).toEqual(["base", "step 1", "step 2", "rim"]);
    expect(
      nodes
        .slice(1, 3)
        .map(
          (node) => node.getMesh()!.listPrimitives()[0].getAttribute("POSITION")!.getArray()![3],
        ),
    ).toEqual([1, 2]);
    expect(nodes[3].getTranslation()).toEqual([5, 3, 0]);
    expect(nodes[3].getRotation()).toEqual([0, 0, 1, 0]);
    expect(nodes[3].getScale()).toEqual([2, 3, 1]);
  });

  it("consumes arrays and sync iterables before returning control", async () => {
    const base = piece("base");
    function* parts() {
      yield base;
    }
    const builds = [buildGlb([base]), buildGlb(parts())];
    base.primitives[0].positions.fill(0);
    for (const built of await Promise.all(builds)) expect(built.metadata.triangleCount).toBe(1);
  });

  it("closes on invalid geometry before pulling more and preserves producer errors", async () => {
    const events: string[] = [];
    async function* invalid() {
      try {
        yield { primitives: [{ positions: new Float32Array(5) }] };
        events.push("over-read");
      } finally {
        await Promise.resolve();
        events.push("closed");
      }
    }
    await expect(buildGlb(invalid())).rejects.toThrow(/positions length/);
    expect(events).toEqual(["closed"]);

    const failure = new Error("rim failed");
    async function* broken() {
      yield piece("base");
      throw failure;
    }
    await expect(buildGlb(broken())).rejects.toBe(failure);
  });

  it("rejects a pending pull promptly on abort, requesting return exactly once", async () => {
    const controller = new AbortController();
    const { signal } = controller;
    const events: string[] = [];
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const source: AsyncIterable<CapturedMesh> = {
      [Symbol.asyncIterator]: () => ({
        async next() {
          events.push("pull");
          await blocked;
          throw new Error("late producer failure");
        },
        async return() {
          events.push("close");
          await blocked;
          throw new Error("late cleanup failure");
        },
      }),
    };
    const pending = buildGlb(source, { signal });
    controller.abort(new Error("superseded"));
    await expect(pending).rejects.toBe(signal.reason);
    await expect(buildGlb(source, { signal })).rejects.toBe(signal.reason);
    release();
    expect(events).toEqual(["pull", "close"]);
  });
});

describe("buildGlb & readGlbDocument", () => {
  it("builds an indexed mesh with full PBR attributes and parses cleanly via @use-gpu/gltf parseBinaryGLTF", async () => {
    const meshes: CapturedMesh[] = [
      {
        name: "Quad",
        primitives: [
          {
            positions: new Float32Array([-1, 0, 0, 1, 0, 0, 1, 2, 0, -1, 2, 0]),
            normals: new Float32Array([0, 0, 3, 0, 0, 3, 0, 0, 3, 0, 0, 3]),
            uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
            colors: new Float32Array([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1]),
            indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
            material: {
              name: "Copper",
              baseColorFactor: [0.85, 0.45, 0.25, 1.0],
              metallicFactor: 0.9,
              roughnessFactor: 0.25,
              emissiveFactor: [0.05, 0.02, 0.0],
              alphaMode: "OPAQUE",
              doubleSided: true,
            },
          },
        ],
      },
    ];

    const result = await buildGlb(meshes, { name: "QuadScene", maxDecimals: 4 });

    expect(result.glb).toBeInstanceOf(Uint8Array);
    expect(result.glb.byteLength).toBeGreaterThan(12);
    expect(result.metadata).toEqual({
      vertexCount: 4,
      triangleCount: 2,
      polyCount: 2,
      materialCount: 1,
      boundingBox: { x: 2, y: 2, z: 0 },
    });
    expect(result.bounds).toEqual({ min: [-1, 0, 0], max: [1, 2, 0] });

    // Verify GLB header magic ('glTF' = 0x46546C67) and version 2
    const header = new DataView(result.glb.buffer, result.glb.byteOffset, 12);
    expect(header.getUint32(0, true)).toBe(0x46546c67);
    expect(header.getUint32(4, true)).toBe(2);
    expect(header.getUint32(8, true)).toBe(result.glb.byteLength);

    // CRITICAL interoperability check: parse directly with @use-gpu/gltf's parseBinaryGLTF
    const parsed = parseBinaryGLTF(toExactArrayBuffer(result.glb));
    expect(parsed).not.toBeNull();
    const json = parsed!.json as Record<string, any>;
    const bin = parsed!.bin as ArrayBuffer;

    expect(bin).toBeInstanceOf(ArrayBuffer);
    expect(bin.byteLength).toBeGreaterThan(0);
    expect(json.asset.version).toBe("2.0");
    expect(json.asset.generator).toBe("@use-gpu/at3d");
    expect(json.meshes).toHaveLength(1);

    const gltfPrim = json.meshes[0].primitives[0];
    expect(gltfPrim.attributes.POSITION).toBeTypeOf("number");
    expect(gltfPrim.attributes.NORMAL).toBeTypeOf("number");
    expect(gltfPrim.attributes.TEXCOORD_0).toBeTypeOf("number");
    expect(gltfPrim.attributes.COLOR_0).toBeTypeOf("number");
    expect(gltfPrim.indices).toBeTypeOf("number");

    // Verify tightly packed (non-interleaved) bufferViews: byteStride must be
    // absent or equal to the accessor's element byte size (required by @use-gpu/gltf GLTFData)
    const typeComponents: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
    const compBytes: Record<number, number> = {
      5120: 1,
      5121: 1,
      5122: 2,
      5123: 2,
      5125: 4,
      5126: 4,
    };
    for (const acc of json.accessors as Array<{
      bufferView?: number;
      type: string;
      componentType: number;
    }>) {
      if (acc.bufferView == null) continue;
      const bv = json.bufferViews[acc.bufferView];
      const expectedStride = typeComponents[acc.type] * compBytes[acc.componentType];
      if (bv.byteStride != null) {
        expect(bv.byteStride).toBe(expectedStride);
      }
    }

    // Verify accessor types and read back binary POSITION & NORMAL directly from bin chunk
    const posAccessor = json.accessors[gltfPrim.attributes.POSITION];
    const posView = json.bufferViews[posAccessor.bufferView];
    expect(posAccessor.type).toBe("VEC3");
    expect(posAccessor.count).toBe(4);
    const posReadback = new Float32Array(
      bin,
      (posView.byteOffset ?? 0) + (posAccessor.byteOffset ?? 0),
      posAccessor.count * 3,
    );
    expect(Array.from(posReadback)).toEqual([-1, 0, 0, 1, 0, 0, 1, 2, 0, -1, 2, 0]);

    const normAccessor = json.accessors[gltfPrim.attributes.NORMAL];
    const normView = json.bufferViews[normAccessor.bufferView];
    const normReadback = new Float32Array(
      bin,
      (normView.byteOffset ?? 0) + (normAccessor.byteOffset ?? 0),
      normAccessor.count * 3,
    );
    // Input normals (0, 0, 3) were normalized to (0, 0, 1)
    expect(Array.from(normReadback)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);

    // Verify PBR material factors survived intact
    const mat = json.materials[gltfPrim.material];
    expect(mat.name).toBe("Copper");
    expect(mat.doubleSided).toBe(true);
    expect(mat.pbrMetallicRoughness.baseColorFactor).toEqual([0.85, 0.45, 0.25, 1.0]);
    expect(mat.pbrMetallicRoughness.metallicFactor).toBe(0.9);
    expect(mat.pbrMetallicRoughness.roughnessFactor).toBe(0.25);
    expect(mat.emissiveFactor).toEqual([0.05, 0.02, 0.0]);

    // Round-trip through readGlbDocument
    const roundTripped = await readGlbDocument(result.glb);
    expect(roundTripped.getRoot().listMeshes()).toHaveLength(1);
    const rtPrim = roundTripped.getRoot().listMeshes()[0].listPrimitives()[0];
    expect(rtPrim.getAttribute("POSITION")?.getCount()).toBe(4);
    expect(rtPrim.getAttribute("TEXCOORD_0")?.getCount()).toBe(4);
    expect(rtPrim.getAttribute("COLOR_0")?.getCount()).toBe(4);
    expect(rtPrim.getIndices()?.getCount()).toBe(6);
  });

  it("builds non-indexed triangle-list meshes and applies node transforms to world bounds", async () => {
    const result = await buildGlb([
      {
        name: "Tri",
        translation: [10, 5, -2],
        scale: [2, 3, 1],
        primitives: [
          {
            positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          },
        ],
      },
    ]);

    expect(result.metadata.vertexCount).toBe(3);
    expect(result.metadata.triangleCount).toBe(1);
    expect(result.bounds.min).toEqual([10, 5, -2]);
    expect(result.bounds.max).toEqual([12, 8, -2]);
    expect(result.metadata.boundingBox).toEqual({ x: 2, y: 3, z: 0 });

    const doc = await readGlbDocument(result.glb);
    const node = doc.getRoot().listNodes()[0];
    expect(node.getTranslation()).toEqual([10, 5, -2]);
    expect(node.getScale()).toEqual([2, 3, 1]);
  });

  it("extracts vec3 positions/normals and vec2 UVs from WebGPU stride-4 vec4 buffers", async () => {
    // 3 vertices in stride-4 vec4 layout (12 floats total)
    const positionsVec4 = new Float32Array([0, 0, 0, 1, 2, 0, 0, 1, 0, 4, 0, 1]);
    const normalsVec4 = new Float32Array([0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0]);
    const uvsVec4 = new Float32Array([0.0, 0.0, 99, 99, 1.0, 0.0, 99, 99, 0.0, 1.0, 99, 99]);

    const result = await buildGlb([
      {
        name: "GpuReadback",
        primitives: [
          {
            positions: positionsVec4,
            positionStride: 4,
            normals: normalsVec4,
            uvs: uvsVec4,
          },
        ],
      },
    ]);

    expect(result.metadata.vertexCount).toBe(3);
    expect(result.metadata.triangleCount).toBe(1);
    expect(result.metadata.boundingBox).toEqual({ x: 2, y: 4, z: 0 });

    const doc = await readGlbDocument(result.glb);
    const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
    expect(Array.from(prim.getAttribute("POSITION")!.getArray()!)).toEqual([
      0, 0, 0, 2, 0, 0, 0, 4, 0,
    ]);
    expect(Array.from(prim.getAttribute("NORMAL")!.getArray()!)).toEqual([
      0, 0, 1, 0, 0, 1, 0, 0, 1,
    ]);
    expect(Array.from(prim.getAttribute("TEXCOORD_0")!.getArray()!)).toEqual([0, 0, 1, 0, 0, 1]);

    // Also verify auto-inference via vertexCount without explicit positionStride
    const inferred = await buildGlb([
      {
        primitives: [
          {
            positions: positionsVec4,
            vertexCount: 3,
          },
        ],
      },
    ]);
    expect(inferred.metadata.vertexCount).toBe(3);
    expect(inferred.metadata.triangleCount).toBe(1);
  });

  it("converts triangle-strip topology to consistent-winding triangle-list", async () => {
    // Strip forming a unit quad in the XY plane facing +Z:
    // v0=(0,0,0), v1=(1,0,0), v2=(0,1,0), v3=(1,1,0)
    // Even tri 0: (0, 1, 2) -> (1,0,0)x(0,1,0) = (0,0,+1)
    // Odd  tri 1: (2, 1, 3) -> (1,-1,0)x(1,0,0) = (0,0,+1)
    const result = await buildGlb([
      {
        name: "StripQuad",
        primitives: [
          {
            positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]),
            topology: "triangle-strip",
          },
        ],
      },
    ]);

    expect(result.metadata.vertexCount).toBe(4);
    expect(result.metadata.triangleCount).toBe(2);

    const doc = await readGlbDocument(result.glb);
    const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
    const pos = prim.getAttribute("POSITION")!.getArray()!;
    const idx = prim.getIndices()!.getArray()!;
    expect(idx.length).toBe(6);

    // Check both triangles have positive Z winding
    for (let t = 0; t < 2; t++) {
      const i0 = idx[t * 3] * 3;
      const i1 = idx[t * 3 + 1] * 3;
      const i2 = idx[t * 3 + 2] * 3;
      const e1x = pos[i1] - pos[i0];
      const e1y = pos[i1 + 1] - pos[i0 + 1];
      const e2x = pos[i2] - pos[i0];
      const e2y = pos[i2 + 1] - pos[i0 + 1];
      const crossZ = e1x * e2y - e1y * e2x;
      expect(crossZ).toBeGreaterThan(0);
    }
  });

  it("culls degenerate and all-zero Use.GPU spacer triangles by default and compacts vertices", async () => {
    // Triangle 0: all-zero spacer (Use.GPU segment == 0)
    // Triangle 1: valid triangle offset at x in [5, 7], y in [5, 7]
    // Triangle 2: collinear degenerate triangle
    const positions = new Float32Array([
      0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 5, 0, 7, 5, 0, 5, 7, 0, 1, 1, 0, 2, 2, 0, 3, 3, 0,
    ]);

    const culled = await buildGlb([{ primitives: [{ positions }] }]);
    expect(culled.metadata.triangleCount).toBe(1);
    expect(culled.metadata.vertexCount).toBe(3);
    // Bounds should NOT be dragged down to (0,0,0) by the culled spacer triangle
    expect(culled.bounds).toEqual({ min: [5, 5, 0], max: [7, 7, 0] });
    expect(culled.metadata.boundingBox).toEqual({ x: 2, y: 2, z: 0 });

    const unculled = await buildGlb([{ primitives: [{ positions }] }], { cullDegenerate: false });
    expect(unculled.metadata.triangleCount).toBe(3);
    expect(unculled.metadata.vertexCount).toBe(9);
  });

  it("optimizes meshes with weld, dedup, and prune when enabled", async () => {
    // Two non-indexed triangles sharing an edge (6 vertices -> should weld to 4 indexed vertices)
    // plus two identical materials across two primitives (should dedup to 1 material).
    const sharedMat = {
      name: "Mat",
      baseColorFactor: [0.2, 0.6, 0.9, 1.0] as [number, number, number, number],
      roughnessFactor: 0.4,
      metallicFactor: 0.1,
    };

    const unwelded = await buildGlb(
      [
        {
          name: "SplitQuad",
          primitives: [
            {
              positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]),
              material: { ...sharedMat },
            },
            {
              positions: new Float32Array([2, 0, 0, 3, 0, 0, 3, 1, 0]),
              material: { ...sharedMat },
            },
          ],
        },
      ],
      { optimize: false },
    );

    expect(unwelded.metadata.vertexCount).toBe(9);
    expect(unwelded.metadata.materialCount).toBe(2);

    const optimized = await buildGlb(
      [
        {
          name: "SplitQuad",
          primitives: [
            {
              positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]),
              material: { ...sharedMat },
            },
            {
              positions: new Float32Array([2, 0, 0, 3, 0, 0, 3, 1, 0]),
              material: { ...sharedMat },
            },
          ],
        },
      ],
      { optimize: { weld: true, dedup: true, prune: true } },
    );

    // First primitive welded from 6 -> 4 vertices; second stays 3 vertices => 7 total
    expect(optimized.metadata.vertexCount).toBe(7);
    expect(optimized.metadata.triangleCount).toBe(3);
    // Identical materials deduplicated to 1
    expect(optimized.metadata.materialCount).toBe(1);

    // Ensure @use-gpu/gltf still parses the optimized GLB cleanly
    const parsed = parseBinaryGLTF(toExactArrayBuffer(optimized.glb));
    expect(parsed).not.toBeNull();
    expect((parsed!.json as any).materials).toHaveLength(1);
  });
});
