/// <reference types="@webgpu/types" />
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { buildGlb } from '../glb';
import { extractAnimatedGlbScene } from './animated-glb-extract';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_AT3D_DIR = path.resolve(__dirname, '../../../../public/at3d');

describe('extractAnimatedGlbScene', () => {
  it('extracts public/at3d/black-tri/awakening.glb with CPUGeometry and KHR_animation_pointer material tracks', async () => {
    const bytes = new Uint8Array(
      await readFile(path.join(PUBLIC_AT3D_DIR, 'black-tri/awakening.glb')),
    );

    const scene = await extractAnimatedGlbScene(bytes);
    expect(scene.nodeCount).toBe(1);
    expect(scene.primitiveCount).toBe(1);
    expect(scene.nodes).toHaveLength(1);

    const node = scene.nodes[0];
    expect(node.name).toBe('BlackTriangle');
    expect(node.meshPrimitives).toHaveLength(1);

    const prim = node.meshPrimitives[0];
    expect(prim.materialName).toBe('AwakeningSurface');
    expect(prim.hasNormals).toBe(true);
    expect(prim.material.albedo[0]).toBeCloseTo(0.02, 5);
    expect(prim.material.albedo[3]).toBeCloseTo(1.0, 5);
    expect(prim.material.roughness).toBeCloseTo(0.96, 5);
    expect(prim.material.metalness).toBeCloseTo(0.0, 5);
    expect(prim.material.emissive).toEqual([0, 0, 0]);

    // Verify Use.GPU CPUGeometry vec4<f32> padding convention
    const { geometry } = prim;
    expect(geometry.count).toBe(24);
    expect(geometry.formats.positions).toBe('vec4<f32>');
    expect(geometry.formats.normals).toBe('vec4<f32>');
    expect(geometry.formats.uvs).toBe('vec4<f32>');
    expect(geometry.attributes.positions.length).toBe(24 * 4);
    expect(geometry.attributes.normals!.length).toBe(24 * 4);
    expect(geometry.attributes.uvs!.length).toBe(24 * 4);

    // Every position w == 1, every normal w == 0, every uv z == 0 && w == 0
    for (let i = 0; i < 24; i++) {
      expect(geometry.attributes.positions[i * 4 + 3]).toBe(1);
      expect(geometry.attributes.normals![i * 4 + 3]).toBe(0);
      expect(geometry.attributes.uvs![i * 4 + 2]).toBe(0);
      expect(geometry.attributes.uvs![i * 4 + 3]).toBe(0);
    }

    // Verify decoded animation clip & lowered <Animate> props
    expect(scene.clips).toHaveLength(1);
    const clip = scene.clips[0];
    expect(clip.name).toBe('Awakening');
    expect(clip.loop).toBe(true);
    expect(clip.mirror).toBe(true);
    expect(clip.nodeTracks).toHaveLength(1);
    expect(clip.materialTracks).toHaveLength(4);

    const lowered = scene.loweredClips[0];
    expect(lowered.duration).toBeCloseTo(6, 5);
    expect(lowered.nodes['BlackTriangle']).toBeDefined();
    expect(lowered.nodes['BlackTriangle'].types).toEqual({ quaternion: 'quat' });
    expect(lowered.nodes['BlackTriangle'].ease).toBe('linear');
    expect(lowered.nodes['BlackTriangle'].tracks.quaternion).toHaveLength(5);

    const matAnim = lowered.materials['AwakeningSurface'];
    expect(matAnim).toBeDefined();
    expect(matAnim.ease).toBe('cosine');
    expect(matAnim.loop).toBe(true);
    expect(matAnim.mirror).toBe(true);
    expect(matAnim.types).toEqual({
      albedo: 'number',
      roughness: 'number',
      metalness: 'number',
      emissive: 'number',
    });
    expect(matAnim.tracks.albedo).toHaveLength(3);
    expect(matAnim.tracks.roughness).toHaveLength(3);
    expect(matAnim.tracks.metalness).toHaveLength(3);
    expect(matAnim.tracks.emissive).toHaveLength(3);
  });

  it('extracts public/at3d/tri/triforce-animated.glb with 3 animated nodes and golden emissive pulse', async () => {
    const bytes = new Uint8Array(
      await readFile(path.join(PUBLIC_AT3D_DIR, 'tri/triforce-animated.glb')),
    );

    const scene = await extractAnimatedGlbScene(bytes);
    expect(scene.nodeCount).toBe(3);
    expect(scene.primitiveCount).toBe(3);
    expect(scene.nodes.map((n) => n.name)).toEqual(['Power', 'Wisdom', 'Courage']);

    for (const node of scene.nodes) {
      expect(node.meshPrimitives).toHaveLength(1);
      expect(node.meshPrimitives[0].materialName).toBe('TriforceGold');
      expect(node.meshPrimitives[0].geometry.count).toBe(24);
    }

    expect(scene.clips).toHaveLength(1);
    const clip = scene.clips[0];
    expect(clip.name).toBe('TriforceSpinAndBreathe');
    expect(clip.loop).toBe(true);
    expect(clip.nodeTracks).toHaveLength(6);
    expect(clip.materialTracks).toHaveLength(1);

    const lowered = scene.loweredClips[0];
    expect(lowered.duration).toBeCloseTo(4, 5);
    for (const name of ['Power', 'Wisdom', 'Courage']) {
      const nodeAnim = lowered.nodes[name];
      expect(nodeAnim).toBeDefined();
      expect(nodeAnim.ease).toBe('linear');
      expect(nodeAnim.loop).toBe(true);
      expect(nodeAnim.types).toEqual({ quaternion: 'quat', position: 'number' });
      expect(nodeAnim.tracks.quaternion).toHaveLength(5);
      expect(nodeAnim.tracks.position).toHaveLength(3);
      // Position track has cosine ease overridden per keyframe on top of linear group ease
      expect(nodeAnim.tracks.position![0].ease).toBe('cosine');
    }

    const matAnim = lowered.materials['TriforceGold'];
    expect(matAnim).toBeDefined();
    expect(matAnim.ease).toBe('cosine');
    expect(matAnim.tracks.emissive).toHaveLength(3);
  });

  it('extracts static GLBs cleanly with 0 clips (supports arbitrary local GLB preview)', async () => {
    const bytes = new Uint8Array(
      await readFile(path.join(PUBLIC_AT3D_DIR, 'black-tri/triangle.glb')),
    );

    const scene = await extractAnimatedGlbScene(bytes);
    expect(scene.nodeCount).toBe(1);
    expect(scene.primitiveCount).toBe(1);
    expect(scene.clips).toEqual([]);
    expect(scene.loweredClips).toEqual([]);
    expect(scene.nodes[0].name).toBe('BlackTriangle');
    expect(scene.nodes[0].meshPrimitives[0].materialName).toBe('Obsidian');
  });

  it('extracts indexed geometry and COLOR_0 vertex colors into CPUGeometry', async () => {
    const built = await buildGlb([
      {
        name: 'ColoredQuad',
        primitives: [
          {
            positions: new Float32Array([
              -1, -1, 0,
               1, -1, 0,
               1,  1, 0,
              -1,  1, 0,
            ]),
            colors: new Float32Array([
              1, 0, 0,
              0, 1, 0,
              0, 0, 1,
              1, 1, 1,
            ]),
            indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
            material: { name: 'VertexLit', doubleSided: true },
          },
        ],
      },
    ]);

    const scene = await extractAnimatedGlbScene(built.glb);
    const prim = scene.nodes[0].meshPrimitives[0];
    expect(prim.hasNormals).toBe(false);
    expect(prim.material.doubleSided).toBe(true);
    expect(prim.geometry.count).toBe(6);
    expect(prim.geometry.formats.indices).toBe('u16');
    expect(prim.geometry.formats.colors).toBe('vec4<f32>');
    expect(Array.from(prim.geometry.attributes.indices!)).toEqual([0, 1, 2, 0, 2, 3]);
    // RGB colors padded with alpha = 1
    expect(prim.geometry.attributes.colors![3]).toBe(1);
    expect(prim.geometry.attributes.colors![7]).toBe(1);
  });
});
