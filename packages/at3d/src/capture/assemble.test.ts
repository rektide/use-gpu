import { describe, expect, it } from 'vitest';
import { parseBinaryGLTF } from '../../../gltf/src/parse';
import { buildGlb } from '../glb';
import { createAt3dBundle, normalizeAt3dScene } from '../scene';
import { assembleCapturedDraw, BAKE_VEC4_STRIDE, groupCapturedDraws } from './assemble';

function writeShadedSurfaceVertex(
  buf: Float32Array,
  idx: number,
  v: {
    world: [number, number, number, number];
    normal: [number, number, number, number];
    tangent?: [number, number, number, number];
    uv?: [number, number, number, number];
    scissor?: [number, number, number, number];
    albedo: [number, number, number, number];
    emissive?: [number, number, number, number];
    material: [number, number, number, number];
  },
) {
  const base = idx * BAKE_VEC4_STRIDE['shaded-surface'] * 4;
  buf.set(v.world, base);
  buf.set(v.normal, base + 4);
  buf.set(v.tangent ?? [1, 0, 0, 1], base + 8);
  buf.set(v.uv ?? [0, 0, 0, 0], base + 12);
  buf.set(v.scissor ?? [1, 1, 1, 1], base + 16);
  buf.set(v.albedo, base + 20);
  buf.set(v.emissive ?? [0, 0, 0, 0], base + 24);
  buf.set(v.material, base + 28);
}

describe('assembleCapturedDraw', () => {
  it('lifts uniform PBR surface attributes into CapturedMaterial and drops redundant COLOR_0', async () => {
    // 2 triangles: 1 valid + 1 spacer (world.w === 0)
    const packed = new Float32Array(6 * BAKE_VEC4_STRIDE['shaded-surface'] * 4);
    const tri: [number, number, number][] = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    ];
    for (let i = 0; i < 3; i++) {
      writeShadedSurfaceVertex(packed, i, {
        world: [...tri[i], 1],
        normal: [0, 0, 2, 0],
        uv: [tri[i][0], tri[i][1], 0, 0],
        albedo: [0.8, 0.25, 0.1, 1],
        emissive: [0.05, 0, 0, 0],
        material: [0.75, 0.2, 1, 0],
      });
    }
    // Vertices 3..5 left all-zero (segment == 0 spacer triangle)

    const assembled = assembleCapturedDraw({
      label: 'CopperTri',
      group: { name: 'CopperPart', rkey: 'copper-part' },
      mode: 'shaded-surface',
      topology: 'triangle-list',
      doubleSided: false,
      vertexCount: 6,
      instanceCount: 1,
      packed,
    });

    expect(assembled).not.toBeNull();
    expect(assembled!.activeTriangles).toBe(1);
    expect(assembled!.culledTriangles).toBe(1);
    expect(assembled!.materialLifted).toBe(true);
    expect(assembled!.hasVertexColors).toBe(false);
    expect(assembled!.primitive.colors).toBeUndefined();
    expect(assembled!.primitive.material?.baseColorFactor?.[0]).toBeCloseTo(0.8, 5);
    expect(assembled!.primitive.material?.metallicFactor).toBeCloseTo(0.75, 5);
    expect(assembled!.primitive.material?.roughnessFactor).toBeCloseTo(0.2, 5);
    expect(assembled!.primitive.material?.emissiveFactor?.[0]).toBeCloseTo(0.05, 5);

    // End-to-end into buildGlb -> createAt3dBundle -> @use-gpu/gltf parseBinaryGLTF
    const groups = groupCapturedDraws([assembled!]);
    expect(groups).toHaveLength(1);
    const built = await buildGlb(groups[0].meshes, { name: groups[0].name });
    const parsed = parseBinaryGLTF(
      built.glb.buffer.slice(built.glb.byteOffset, built.glb.byteOffset + built.glb.byteLength),
    );
    const json = parsed?.json as {
      materials: Array<{ pbrMetallicRoughness: { metallicFactor: number; roughnessFactor: number } }>;
    };
    expect(json.materials[0].pbrMetallicRoughness.metallicFactor).toBeCloseTo(0.75, 4);
    expect(json.materials[0].pbrMetallicRoughness.roughnessFactor).toBeCloseTo(0.2, 4);

    const bundle = await createAt3dBundle({
      name: 'Baked Scene',
      models: [{ rkey: groups[0].rkey, name: groups[0].name, glb: built.glb, metadata: built.metadata }],
    });
    const norm = normalizeAt3dScene(bundle.scene);
    expect(norm.entities).toHaveLength(1);
    expect(norm.issues).toEqual([]);
  });

  it('preserves per-vertex COLOR_0 when surface albedo varies spatially and culls scissored triangles', () => {
    const packed = new Float32Array(6 * BAKE_VEC4_STRIDE['shaded-surface'] * 4);
    // Triangle 0: gradient colors
    writeShadedSurfaceVertex(packed, 0, {
      world: [0, 0, 0, 1],
      normal: [0, 0, 1, 0],
      albedo: [1, 0, 0, 1],
      material: [0.1, 0.6, 1, 0],
    });
    writeShadedSurfaceVertex(packed, 1, {
      world: [1, 0, 0, 1],
      normal: [0, 0, 1, 0],
      albedo: [0, 1, 0, 1],
      material: [0.1, 0.6, 1, 0],
    });
    writeShadedSurfaceVertex(packed, 2, {
      world: [0, 1, 0, 1],
      normal: [0, 0, 1, 0],
      albedo: [0, 0, 1, 1],
      material: [0.1, 0.6, 1, 0],
    });
    // Triangle 1: scissored out (scissor.x < 0)
    for (let i = 3; i < 6; i++) {
      writeShadedSurfaceVertex(packed, i, {
        world: [i, 0, 0, 1],
        normal: [0, 0, 1, 0],
        scissor: [-0.5, 1, 1, 1],
        albedo: [1, 1, 1, 1],
        material: [0, 0.5, 1, 0],
      });
    }

    const assembled = assembleCapturedDraw({
      mode: 'shaded-surface',
      topology: 'triangle-list',
      doubleSided: true,
      vertexCount: 6,
      instanceCount: 1,
      packed,
    });

    expect(assembled).not.toBeNull();
    expect(assembled!.activeTriangles).toBe(1);
    expect(assembled!.culledTriangles).toBe(1);
    expect(assembled!.hasVertexColors).toBe(true);
    expect(assembled!.primitive.colors).toHaveLength(12);
    expect(assembled!.primitive.material?.baseColorFactor).toEqual([1, 1, 1, 1]);
    expect(assembled!.primitive.material?.doubleSided).toBe(true);
  });

  it('expands multi-instance triangle-strips per instance without bridging across instances', () => {
    // 2 instances, each a 4-vertex quad strip (2 triangles per instance = 4 total)
    const packed = new Float32Array(8 * BAKE_VEC4_STRIDE.solid * 4);
    const setSolid = (idx: number, x: number, y: number, z: number) => {
      const base = idx * BAKE_VEC4_STRIDE.solid * 4;
      packed.set([x, y, z, 1], base);
      packed.set([0, 0, 0, 0], base + 4);
      packed.set([0.2, 0.6, 1.0, 1.0], base + 8);
      packed.set([1, 1, 1, 1], base + 12);
    };

    // Instance 0 at z = 0
    setSolid(0, 0, 0, 0);
    setSolid(1, 1, 0, 0);
    setSolid(2, 0, 1, 0);
    setSolid(3, 1, 1, 0);
    // Instance 1 at z = 5
    setSolid(4, 0, 0, 5);
    setSolid(5, 1, 0, 5);
    setSolid(6, 0, 1, 5);
    setSolid(7, 1, 1, 5);

    const assembled = assembleCapturedDraw({
      mode: 'solid',
      topology: 'triangle-strip',
      doubleSided: false,
      vertexCount: 4,
      instanceCount: 2,
      packed,
    });

    expect(assembled).not.toBeNull();
    expect(assembled!.activeTriangles).toBe(4);
    // Ensure no triangle mixes z = 0 and z = 5 vertices
    const pos = assembled!.primitive.positions;
    for (let t = 0; t < 4; t++) {
      const z0 = pos[t * 9 + 2];
      const z1 = pos[t * 9 + 5];
      const z2 = pos[t * 9 + 8];
      expect(z0).toBe(z1);
      expect(z1).toBe(z2);
    }
  });
});
