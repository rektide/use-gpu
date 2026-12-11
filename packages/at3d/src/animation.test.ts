/// <reference types="@webgpu/types" />
import { Accessor, AnimationSampler, Document } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import { parseBinaryGLTF } from '../../gltf/src/parse';
import {
  KHR_ANIMATION_POINTER,
  attachClipToDocument,
  clipToUseGpuAnimateProps,
  decodeAnimatedGlb,
  decodeDocumentAnimations,
  encodeAnimatedGlb,
  makeAxisSpinKeyframes,
  unrollMirroredClip,
  validateAnimationClip,
} from './animation';
import type { ReversibleAnimationClip, Vec4 } from './animation';
import type { CapturedMaterial, CapturedMesh } from './glb';
import type { Vec3 } from './types';

function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/** Equilateral triangle centered at the origin in the XY plane. */
function makeTriangleMesh(
  name: string,
  translation: Vec3,
  material: CapturedMaterial,
): CapturedMesh {
  const h = Math.sqrt(3) / 2;
  return {
    name,
    translation,
    primitives: [
      {
        positions: new Float32Array([
          -0.5, -h / 3, 0,
           0.5, -h / 3, 0,
           0.0, (2 * h) / 3, 0,
        ]),
        normals: new Float32Array([
          0, 0, 1,
          0, 0, 1,
          0, 0, 1,
        ]),
        material,
      },
    ],
  };
}

function expectTupleCloseTo(actual: readonly number[], expected: readonly number[], digits = 5): void {
  expect(actual).toHaveLength(expected.length);
  for (let i = 0; i < expected.length; i++) {
    expect(actual[i]).toBeCloseTo(expected[i], digits);
  }
}

describe('makeAxisSpinKeyframes', () => {
  it('generates shortest-arc-safe 90-degree Y-axis keyframes for a 360-degree turn', () => {
    const kfs = makeAxisSpinKeyframes([0, 1, 0], 4, 1, 4);
    expect(kfs).toHaveLength(5);
    expect(kfs.map((k) => k.time)).toEqual([0, 1, 2, 3, 4]);

    const s45 = Math.SQRT1_2;
    expectTupleCloseTo(kfs[0].value, [0, 0, 0, 1]);
    expectTupleCloseTo(kfs[1].value, [0, s45, 0, s45]);
    expectTupleCloseTo(kfs[2].value, [0, 1, 0, 0]);
    expectTupleCloseTo(kfs[3].value, [0, s45, 0, -s45]);
    expectTupleCloseTo(kfs[4].value, [0, 0, 0, -1]);

    // Every adjacent segment must remain strictly in the same hemisphere (dot > 0)
    // and have unit length.
    for (let i = 0; i < kfs.length; i++) {
      const [x, y, z, w] = kfs[i].value;
      expect(x * x + y * y + z * z + w * w).toBeCloseTo(1, 6);
      if (i > 0) {
        const prev = kfs[i - 1].value;
        const dot = prev[0] * x + prev[1] * y + prev[2] * z + prev[3] * w;
        expect(dot).toBeCloseTo(Math.SQRT1_2, 6);
        expect(dot).toBeGreaterThan(0);
      }
    }
  });

  it('rejects invalid axis, duration, turns, or stepsPerTurn < 3', () => {
    expect(() => makeAxisSpinKeyframes([0, 1, 0], 4, 1, 2)).toThrow(RangeError);
    expect(() => makeAxisSpinKeyframes([0, 0, 0], 4)).toThrow(RangeError);
    expect(() => makeAxisSpinKeyframes([0, 1, 0], 0)).toThrow(RangeError);
    expect(() => makeAxisSpinKeyframes([0, 1, 0], -2)).toThrow(RangeError);
    expect(() => makeAxisSpinKeyframes([0, 1, 0], 4, 0)).toThrow(RangeError);
  });
});

describe('Triforce motion prototype (3-node Y-spin + breathing)', () => {
  it('round-trips 3 spinning & breathing Triforce nodes through binary GLB and Use.GPU <Animate> props', async () => {
    const goldMat: CapturedMaterial = {
      name: 'TriforceGold',
      baseColorFactor: [1.0, 0.84, 0.2, 1.0],
      metallicFactor: 0.95,
      roughnessFactor: 0.2,
      emissiveFactor: [0.15, 0.1, 0.0],
      doubleSided: true,
    };

    const h = Math.sqrt(3) / 2;
    const powerRest: Vec3 = [0, h / 2, 0];
    const wisdomRest: Vec3 = [-0.5, -h / 2, 0];
    const courageRest: Vec3 = [0.5, -h / 2, 0];

    const powerOut: Vec3 = [0, h / 2 + 0.35, 0];
    const wisdomOut: Vec3 = [-0.8, -h / 2 - 0.2, 0];
    const courageOut: Vec3 = [0.8, -h / 2 - 0.2, 0];

    const meshes: CapturedMesh[] = [
      makeTriangleMesh('Power', powerRest, { ...goldMat }),
      makeTriangleMesh('Wisdom', wisdomRest, { ...goldMat }),
      makeTriangleMesh('Courage', courageRest, { ...goldMat }),
    ];

    const spinY = makeAxisSpinKeyframes([0, 1, 0], 4, 1, 4);

    const clip: ReversibleAnimationClip = {
      name: 'TriforceMotion',
      loop: true,
      mirror: false,
      nodeTracks: [
        { targetNodeName: 'Power', prop: 'quaternion', ease: 'linear', keyframes: spinY },
        {
          targetNodeName: 'Power',
          prop: 'position',
          ease: 'linear',
          keyframes: [
            { time: 0, value: powerRest },
            { time: 2, value: powerOut },
            { time: 4, value: powerRest },
          ],
        },
        { targetNodeName: 'Wisdom', prop: 'quaternion', ease: 'linear', keyframes: spinY },
        {
          targetNodeName: 'Wisdom',
          prop: 'position',
          ease: 'linear',
          keyframes: [
            { time: 0, value: wisdomRest },
            { time: 2, value: wisdomOut },
            { time: 4, value: wisdomRest },
          ],
        },
        { targetNodeName: 'Courage', prop: 'quaternion', ease: 'linear', keyframes: spinY },
        {
          targetNodeName: 'Courage',
          prop: 'position',
          ease: 'linear',
          keyframes: [
            { time: 0, value: courageRest },
            { time: 2, value: courageOut },
            { time: 4, value: courageRest },
          ],
        },
      ],
      materialTracks: [],
    };

    const built = await encodeAnimatedGlb(meshes, [clip], { name: 'TriforceScene' });
    expect(built.metadata.hasAnimations).toBe(true);
    // All 3 Triforce pieces share 1 deduplicated triangle mesh instantiated by 3 named nodes.
    expect(built.metadata.triangleCount).toBe(1);

    // 1. Parse directly with @use-gpu/gltf's parseBinaryGLTF
    const parsed = parseBinaryGLTF(toExactArrayBuffer(built.glb));
    expect(parsed).not.toBeNull();
    const json = parsed!.json as Record<string, any>;
    expect(json.meshes).toHaveLength(1);
    expect(json.nodes).toHaveLength(3);
    expect(json.nodes.every((n: any) => n.mesh === 0)).toBe(true);
    expect(json.animations).toHaveLength(1);
    expect(json.animations[0].name).toBe('TriforceMotion');
    expect(json.animations[0].channels).toHaveLength(6);
    expect(json.animations[0].samplers).toHaveLength(6);
    expect(json.extensionsUsed).toBeUndefined();

    const gltfPaths = json.animations[0].channels.map((c: any) => c.target.path);
    expect(gltfPaths.filter((p: string) => p === 'rotation')).toHaveLength(3);
    expect(gltfPaths.filter((p: string) => p === 'translation')).toHaveLength(3);
    for (const s of json.animations[0].samplers) {
      expect(s.interpolation).toBe('LINEAR');
    }

    // 2. Decode back via decodeAnimatedGlb and verify lossless round-trip
    const decoded = await decodeAnimatedGlb(built.glb);
    expect(decoded.clips).toHaveLength(1);
    const rtClip = decoded.clips[0];
    expect(rtClip.name).toBe('TriforceMotion');
    expect(rtClip.loop).toBe(true);
    expect(rtClip.mirror).toBe(false);
    expect(rtClip.nodeTracks).toHaveLength(6);
    expect(rtClip.materialTracks).toHaveLength(0);

    for (let t = 0; t < clip.nodeTracks.length; t++) {
      const orig = clip.nodeTracks[t];
      const rt = rtClip.nodeTracks[t];
      expect(rt.targetNodeName).toBe(orig.targetNodeName);
      expect(rt.prop).toBe(orig.prop);
      expect(rt.ease).toBe(orig.ease);
      expect(rt.keyframes).toHaveLength(orig.keyframes.length);
      for (let k = 0; k < orig.keyframes.length; k++) {
        expect(rt.keyframes[k].time).toBeCloseTo(orig.keyframes[k].time, 5);
        expectTupleCloseTo(rt.keyframes[k].value, orig.keyframes[k].value, 5);
      }
    }

    // 3. Lower into Use.GPU <Animate> props and verify exact prop shapes
    const lowered = clipToUseGpuAnimateProps(rtClip);
    expect(lowered.name).toBe('TriforceMotion');
    expect(lowered.duration).toBeCloseTo(4, 5);
    expect(Object.keys(lowered.nodes).sort()).toEqual(['Courage', 'Power', 'Wisdom']);
    expect(Object.keys(lowered.materials)).toEqual([]);

    for (const nodeName of ['Power', 'Wisdom', 'Courage']) {
      const animProps = lowered.nodes[nodeName];
      expect(animProps.ease).toBe('linear');
      expect(animProps.loop).toBe(true);
      expect(animProps.mirror).toBe(false);
      expect(animProps.duration).toBeCloseTo(4, 5);
      expect(animProps.types).toEqual({
        quaternion: 'quat',
        position: 'number',
      });
      expect(animProps.tracks.quaternion).toHaveLength(5);
      expect(animProps.tracks.position).toHaveLength(3);
    }
  });
});

describe('Material awakening prototype ("dull black -> glossy obsidian -> glowing gold")', () => {
  it('round-trips albedo, roughness, metalness, and emissive via KHR_animation_pointer into <Animate> props', async () => {
    const meshes: CapturedMesh[] = [
      makeTriangleMesh('AwakeningTri', [0, 0, 0], {
        name: 'AwakeningMat',
        baseColorFactor: [0.04, 0.04, 0.04, 1.0],
        roughnessFactor: 0.95,
        metallicFactor: 0.0,
        emissiveFactor: [0.0, 0.0, 0.0],
        doubleSided: true,
      }),
    ];

    const clip: ReversibleAnimationClip = {
      name: 'Awakening',
      loop: false,
      mirror: true,
      nodeTracks: [],
      materialTracks: [
        {
          targetMaterialName: 'AwakeningMat',
          prop: 'albedo',
          ease: 'linear',
          keyframes: [
            { time: 0.0, value: [0.04, 0.04, 0.04, 1.0] },
            { time: 1.5, value: [0.06, 0.06, 0.08, 1.0] },
            { time: 3.0, value: [1.0, 0.82, 0.22, 1.0] },
          ],
        },
        {
          targetMaterialName: 'AwakeningMat',
          prop: 'roughness',
          ease: 'linear',
          keyframes: [
            { time: 0.0, value: 0.95 },
            { time: 1.5, value: 0.12 },
            { time: 3.0, value: 0.18 },
          ],
        },
        {
          targetMaterialName: 'AwakeningMat',
          prop: 'metalness',
          ease: 'linear',
          keyframes: [
            { time: 0.0, value: 0.0 },
            { time: 1.5, value: 0.25 },
            { time: 3.0, value: 1.0 },
          ],
        },
        {
          targetMaterialName: 'AwakeningMat',
          prop: 'emissive',
          ease: 'linear',
          keyframes: [
            { time: 0.0, value: [0.0, 0.0, 0.0] },
            { time: 1.5, value: [0.05, 0.03, 0.0] },
            { time: 3.0, value: [0.6, 0.42, 0.05] },
          ],
        },
      ],
    };

    const built = await encodeAnimatedGlb(meshes, [clip], { name: 'AwakeningScene' });
    expect(built.metadata.hasAnimations).toBe(true);

    // 1. Inspect raw glTF JSON via @use-gpu/gltf parseBinaryGLTF
    const parsed = parseBinaryGLTF(toExactArrayBuffer(built.glb));
    expect(parsed).not.toBeNull();
    const json = parsed!.json as Record<string, any>;

    expect(json.extensionsUsed).toContain(KHR_ANIMATION_POINTER);
    expect(json.extensionsRequired).toBeUndefined();
    expect(json.animations).toHaveLength(1);
    expect(json.animations[0].channels).toHaveLength(4);

    const pointers = json.animations[0].channels.map((ch: any) => {
      expect(ch.target.path).toBe('pointer');
      expect(ch.target.node).toBeUndefined();
      return ch.target.extensions[KHR_ANIMATION_POINTER].pointer;
    });
    expect(pointers).toEqual([
      '/materials/0/pbrMetallicRoughness/baseColorFactor',
      '/materials/0/pbrMetallicRoughness/roughnessFactor',
      '/materials/0/pbrMetallicRoughness/metallicFactor',
      '/materials/0/emissiveFactor',
    ]);

    // 2. Decode back via decodeAnimatedGlb
    const decoded = await decodeAnimatedGlb(built.glb);
    expect(decoded.clips).toHaveLength(1);
    const rtClip = decoded.clips[0];
    expect(rtClip.name).toBe('Awakening');
    expect(rtClip.loop).toBe(false);
    expect(rtClip.mirror).toBe(true);
    expect(rtClip.materialTracks).toHaveLength(4);

    for (let i = 0; i < clip.materialTracks.length; i++) {
      const orig = clip.materialTracks[i];
      const rt = rtClip.materialTracks[i];
      expect(rt.targetMaterialName).toBe(orig.targetMaterialName);
      expect(rt.prop).toBe(orig.prop);
      expect(rt.ease).toBe(orig.ease);
      expect(rt.keyframes).toHaveLength(orig.keyframes.length);
      for (let k = 0; k < orig.keyframes.length; k++) {
        expect(rt.keyframes[k].time).toBeCloseTo(orig.keyframes[k].time, 5);
        if (typeof orig.keyframes[k].value === 'number') {
          expect(rt.keyframes[k].value as number).toBeCloseTo(orig.keyframes[k].value as number, 5);
        } else {
          expectTupleCloseTo(rt.keyframes[k].value as number[], orig.keyframes[k].value as number[], 5);
        }
      }
    }

    // 3. Lower to Use.GPU <Animate> props for <PBRMaterial>
    const lowered = clipToUseGpuAnimateProps(rtClip);
    expect(lowered.duration).toBeCloseTo(3.0, 5);
    expect(Object.keys(lowered.materials)).toEqual(['AwakeningMat']);
    const matAnim = lowered.materials['AwakeningMat'];
    expect(matAnim.ease).toBe('linear');
    expect(matAnim.loop).toBe(false);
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
    expectTupleCloseTo(matAnim.tracks.albedo![2].value, [1.0, 0.82, 0.22, 1.0], 5);
    expect(matAnim.tracks.roughness![1].value).toBeCloseTo(0.12, 5);
    expect(matAnim.tracks.metalness![2].value).toBeCloseTo(1.0, 5);
    expectTupleCloseTo(matAnim.tracks.emissive![2].value, [0.6, 0.42, 0.05], 5);
  });

  it('keeps distinct named materials separate even when initial resting factors match', async () => {
    const dullBlack = {
      baseColorFactor: [0.04, 0.04, 0.04, 1.0] as Vec4,
      roughnessFactor: 0.95,
      metallicFactor: 0.0,
      emissiveFactor: [0, 0, 0] as Vec3,
    };

    const meshes: CapturedMesh[] = [
      makeTriangleMesh('Power', [0, 1, 0], { name: 'PowerMat', ...dullBlack }),
      makeTriangleMesh('Wisdom', [-1, 0, 0], { name: 'WisdomMat', ...dullBlack }),
    ];

    const clip: ReversibleAnimationClip = {
      name: 'StaggeredAwakening',
      nodeTracks: [],
      materialTracks: [
        {
          targetMaterialName: 'PowerMat',
          prop: 'metalness',
          ease: 'cosine',
          keyframes: [
            { time: 0, value: 0 },
            { time: 1, value: 1 },
          ],
        },
        {
          targetMaterialName: 'WisdomMat',
          prop: 'metalness',
          ease: 'hold',
          keyframes: [
            { time: 0, value: 0 },
            { time: 2, value: 1 },
          ],
        },
      ],
    };

    const built = await encodeAnimatedGlb(meshes, [clip]);
    expect(built.metadata.materialCount).toBe(2);

    const decoded = await decodeAnimatedGlb(built.glb);
    expect(decoded.clips[0].materialTracks[0].targetMaterialName).toBe('PowerMat');
    expect(decoded.clips[0].materialTracks[0].ease).toBe('cosine');
    expect(decoded.clips[0].materialTracks[1].targetMaterialName).toBe('WisdomMat');
    expect(decoded.clips[0].materialTracks[1].ease).toBe('hold');
  });
});

describe('Interpolation modes, mixed eases, and mirror unrolling', () => {
  it('round-trips hold (STEP) and cosine (zero-tangent CUBICSPLINE) and lowers mixed eases per keyframe', async () => {
    const meshes: CapturedMesh[] = [
      makeTriangleMesh('Piece', [0, 0, 0], { name: 'Mat' }),
    ];

    const clip: ReversibleAnimationClip = {
      name: 'MixedEase',
      loop: true,
      nodeTracks: [
        {
          targetNodeName: 'Piece',
          prop: 'position',
          ease: 'cosine',
          keyframes: [
            { time: 0, value: [0, 0, 0] },
            { time: 2, value: [0, 3, 0] },
          ],
        },
        {
          targetNodeName: 'Piece',
          prop: 'scale',
          ease: 'hold',
          keyframes: [
            { time: 0, value: [1, 1, 1] },
            { time: 1, value: [2, 2, 2] },
            { time: 2, value: [1, 1, 1] },
          ],
        },
      ],
      materialTracks: [],
    };

    const built = await encodeAnimatedGlb(meshes, [clip]);
    const parsed = parseBinaryGLTF(toExactArrayBuffer(built.glb));
    const json = parsed!.json as Record<string, any>;
    expect(json.animations[0].samplers[0].interpolation).toBe('CUBICSPLINE');
    expect(json.animations[0].samplers[0].extras).toEqual({ usegpu: { ease: 'cosine' } });
    expect(json.animations[0].samplers[1].interpolation).toBe('STEP');

    const decoded = await decodeAnimatedGlb(built.glb);
    const rt = decoded.clips[0];
    expect(rt.nodeTracks[0].ease).toBe('cosine');
    expect(rt.nodeTracks[1].ease).toBe('hold');
    expectTupleCloseTo(rt.nodeTracks[0].keyframes[1].value, [0, 3, 0], 5);

    const lowered = clipToUseGpuAnimateProps(rt);
    const nodeAnim = lowered.nodes['Piece'];
    expect(nodeAnim.ease).toBe('cosine');
    expect(nodeAnim.tracks.position![0].ease).toBeUndefined();
    expect(nodeAnim.tracks.scale![0].ease).toBe('hold');
    expect(nodeAnim.tracks.scale![1].ease).toBe('hold');
  });

  it('unrolls mirrored clips into [0..2T] forward-then-reverse keyframes', () => {
    const clip: ReversibleAnimationClip = {
      name: 'Pulse',
      loop: true,
      mirror: true,
      nodeTracks: [
        {
          targetNodeName: 'Tri',
          prop: 'scale',
          ease: 'linear',
          keyframes: [
            { time: 0, value: [1, 1, 1] },
            { time: 1, value: [2, 2, 2] },
          ],
        },
      ],
      materialTracks: [],
    };

    const unrolled = unrollMirroredClip(clip);
    expect(unrolled.mirror).toBe(false);
    expect(unrolled.loop).toBe(true);
    expect(unrolled.nodeTracks[0].keyframes).toEqual([
      { time: 0, value: [1, 1, 1] },
      { time: 1, value: [2, 2, 2] },
      { time: 2, value: [1, 1, 1] },
    ]);
  });
});

describe('Validation & reversible subset enforcement', () => {
  const baseMeshes = (): CapturedMesh[] => [
    makeTriangleMesh('Power', [0, 0, 0], { name: 'GoldMat' }),
  ];

  it('rejects empty keyframe lists', () => {
    const clip: ReversibleAnimationClip = {
      name: 'Empty',
      nodeTracks: [
        { targetNodeName: 'Power', prop: 'position', ease: 'linear', keyframes: [] },
      ],
      materialTracks: [],
    };
    expect(() => validateAnimationClip(clip)).toThrow(/non-empty/);
  });

  it('rejects negative keyframe times', () => {
    const clip: ReversibleAnimationClip = {
      name: 'NegTime',
      nodeTracks: [
        {
          targetNodeName: 'Power',
          prop: 'position',
          ease: 'linear',
          keyframes: [
            { time: -0.5, value: [0, 0, 0] },
            { time: 1, value: [1, 0, 0] },
          ],
        },
      ],
      materialTracks: [],
    };
    expect(() => validateAnimationClip(clip)).toThrow(/non-negative/);
  });

  it('rejects non-monotonic (equal or decreasing) keyframe times', () => {
    const duplicateTimeClip: ReversibleAnimationClip = {
      name: 'DupTime',
      nodeTracks: [
        {
          targetNodeName: 'Power',
          prop: 'position',
          ease: 'linear',
          keyframes: [
            { time: 0, value: [0, 0, 0] },
            { time: 1, value: [1, 0, 0] },
            { time: 1, value: [2, 0, 0] },
          ],
        },
      ],
      materialTracks: [],
    };
    expect(() => validateAnimationClip(duplicateTimeClip)).toThrow(/strictly greater/);

    const decreasingTimeClip: ReversibleAnimationClip = {
      name: 'Backwards',
      nodeTracks: [],
      materialTracks: [
        {
          targetMaterialName: 'GoldMat',
          prop: 'roughness',
          ease: 'linear',
          keyframes: [
            { time: 0, value: 1 },
            { time: 2, value: 0.5 },
            { time: 1.5, value: 0.1 },
          ],
        },
      ],
    };
    expect(() => validateAnimationClip(decreasingTimeClip)).toThrow(/strictly greater/);
  });

  it('rejects zero-length quaternions and duplicate target channels', () => {
    const zeroQuat: ReversibleAnimationClip = {
      name: 'BadQuat',
      nodeTracks: [
        {
          targetNodeName: 'Power',
          prop: 'quaternion',
          ease: 'linear',
          keyframes: [
            { time: 0, value: [0, 0, 0, 0] },
            { time: 1, value: [0, 0, 0, 1] },
          ],
        },
      ],
      materialTracks: [],
    };
    expect(() => validateAnimationClip(zeroQuat)).toThrow(/positive finite length/);

    const duplicateChannel: ReversibleAnimationClip = {
      name: 'DupChannel',
      nodeTracks: [
        {
          targetNodeName: 'Power',
          prop: 'position',
          ease: 'linear',
          keyframes: [{ time: 0, value: [0, 0, 0] }],
        },
        {
          targetNodeName: 'Power',
          prop: 'position',
          ease: 'linear',
          keyframes: [{ time: 0, value: [1, 1, 1] }],
        },
      ],
      materialTracks: [],
    };
    expect(() => validateAnimationClip(duplicateChannel)).toThrow(/duplicate node track/);
  });

  it('rejects unknown target node and material names when attaching to a Document', async () => {
    const unknownNodeClip: ReversibleAnimationClip = {
      name: 'BadNode',
      nodeTracks: [
        {
          targetNodeName: 'MissingNode',
          prop: 'position',
          ease: 'linear',
          keyframes: [
            { time: 0, value: [0, 0, 0] },
            { time: 1, value: [1, 0, 0] },
          ],
        },
      ],
      materialTracks: [],
    };
    await expect(encodeAnimatedGlb(baseMeshes(), [unknownNodeClip])).rejects.toThrow(
      /Unknown animation target node "MissingNode"/,
    );

    const unknownMatClip: ReversibleAnimationClip = {
      name: 'BadMat',
      nodeTracks: [],
      materialTracks: [
        {
          targetMaterialName: 'MissingMat',
          prop: 'roughness',
          ease: 'linear',
          keyframes: [
            { time: 0, value: 0.5 },
            { time: 1, value: 0.1 },
          ],
        },
      ],
    };
    await expect(encodeAnimatedGlb(baseMeshes(), [unknownMatClip])).rejects.toThrow(
      /Unknown animation target material "MissingMat"/,
    );
  });

  it('rejects non-zero-tangent CUBICSPLINE samplers outside the reversible subset', () => {
    const doc = new Document();
    const buf = doc.createBuffer();
    const node = doc.createNode('Power');
    doc.createScene('Scene').addChild(node);

    const input = doc
      .createAccessor()
      .setType(Accessor.Type.SCALAR)
      .setArray(new Float32Array([0, 1]))
      .setBuffer(buf);
    // Non-zero out-tangent on keyframe 0: [in, val, out, in, val, out]
    const output = doc
      .createAccessor()
      .setType(Accessor.Type.VEC3)
      .setArray(
        new Float32Array([
          0, 0, 0,   0, 0, 0,   5, 0, 0,
          0, 0, 0,   1, 0, 0,   0, 0, 0,
        ]),
      )
      .setBuffer(buf);
    const sampler = doc
      .createAnimationSampler()
      .setInput(input)
      .setOutput(output)
      .setInterpolation(AnimationSampler.Interpolation.CUBICSPLINE);
    const channel = doc
      .createAnimationChannel()
      .setTargetNode(node)
      .setTargetPath('translation')
      .setSampler(sampler);
    doc.createAnimation('ArbitrarySpline').addSampler(sampler).addChannel(channel);

    expect(() => decodeDocumentAnimations(doc)).toThrow(/outside the reversible subset/);

    // Meanwhile attachClipToDocument succeeds cleanly on the same document with valid tracks
    const validClip: ReversibleAnimationClip = {
      name: 'Valid',
      nodeTracks: [
        {
          targetNodeName: 'Power',
          prop: 'scale',
          ease: 'linear',
          keyframes: [
            { time: 0, value: [1, 1, 1] },
            { time: 1, value: [2, 2, 2] },
          ],
        },
      ],
      materialTracks: [],
    };
    expect(() => attachClipToDocument(doc, validClip)).not.toThrow();
  });
});
