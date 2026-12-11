import { describe, expect, it } from 'vitest';
import { buildGlb } from './glb';
import {
  computeBlobKey,
  createAt3dBundle,
  degreesToRadians,
  normalizeAt3dScene,
  radiansToDegrees,
  sha256Hex,
} from './scene';
import type { At3dSceneRecord } from './types';

describe('radians/degrees helpers', () => {
  it('converts cleanly between radians and degrees without -0', () => {
    expect(radiansToDegrees(Math.PI)).toBeCloseTo(180, 10);
    expect(radiansToDegrees(Math.PI / 2)).toBeCloseTo(90, 10);
    expect(Object.is(radiansToDegrees(-0), 0)).toBe(true);

    expect(degreesToRadians(180)).toBeCloseTo(Math.PI, 10);
    expect(degreesToRadians(45)).toBeCloseTo(Math.PI / 4, 10);
    expect(Object.is(degreesToRadians(-0), 0)).toBe(true);
  });

  it('computes standard SHA-256 hex digests for content-derived blob keys', async () => {
    const digest = await sha256Hex(new TextEncoder().encode('abc'));
    expect(digest).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('normalizeAt3dScene', () => {
  const baseTimestamps = {
    createdAt: '2026-12-11T00:00:00Z',
    updatedAt: '2026-12-11T00:00:00Z',
  };

  it('normalizes scenes, applies defaults, and converts radians to degrees', () => {
    const scene: At3dSceneRecord = {
      $type: 'app.at3d.scene',
      name: 'Studio',
      description: 'Test studio',
      ...baseTimestamps,
      spawnPoint: { position: [0, 1.7, 5], rotation: [0, Math.PI, 0] },
      bounds: { min: [-10, 0, -10], max: [10, 6, 10] },
      objects: [
        {
          name: 'Floor',
          primitive: { shape: 'plane', color: '#808080' },
          transform: { rotation: [-Math.PI / 2, 0, 0], scale: [10, 10, 1] },
        },
        {
          name: 'Statue',
          modelRef: 'at://did:plc:artist/app.at3d.model/statue1',
          transform: { position: [1, 0, -2] },
          visible: false,
        },
      ],
      lights: [
        {
          lightType: 'spot',
          transform: { position: [0, 5, 2], rotation: [-Math.PI / 4, 0, 0] },
        },
      ],
    };

    const normalized = normalizeAt3dScene(scene);
    expect(normalized.issues).toEqual([]);

    const floor = normalized.entities[0];
    expect(floor.kind).toBe('primitive');
    if (floor.kind === 'primitive') {
      expect(floor.shape).toBe('plane');
      expect(floor.material).toEqual({
        color: '#808080',
        roughness: 0.5,
        metalness: 0,
        opacity: 1,
      });
      expect(floor.transform.position).toEqual([0, 0, 0]);
      expect(floor.transform.rotationRad[0]).toBeCloseTo(-Math.PI / 2, 10);
      expect(floor.transform.rotationDeg[0]).toBeCloseTo(-90, 10);
      expect(floor.transform.scale).toEqual([10, 10, 1]);
      expect(floor.visible).toBe(true);
      expect(floor.physics).toBe('none');
    }

    const statue = normalized.entities[1];
    expect(statue.kind).toBe('model');
    if (statue.kind === 'model') {
      expect(statue.modelRef).toBe('at://did:plc:artist/app.at3d.model/statue1');
      expect(statue.transform.position).toEqual([1, 0, -2]);
      expect(statue.transform.rotationRad).toEqual([0, 0, 0]);
      expect(statue.transform.rotationDeg).toEqual([0, 0, 0]);
      expect(statue.transform.scale).toEqual([1, 1, 1]);
      expect(statue.visible).toBe(false);
    }

    expect(normalized.lights).toHaveLength(1);
    expect(normalized.lights[0]).toMatchObject({
      kind: 'light',
      lightType: 'spot',
      color: '#ffffff',
      intensity: 1,
      castShadow: false,
      range: 0,
      angle: Math.PI / 4,
    });
    expect(normalized.lights[0].transform.rotationDeg[0]).toBeCloseTo(-45, 10);

    expect(normalized.spawnPoint.position).toEqual([0, 1.7, 5]);
    expect(normalized.spawnPoint.rotationDeg[1]).toBeCloseTo(180, 10);
  });

  it('rejects non-numeric values in numeric fields', () => {
    const invalidScene = {
      name: 'Invalid',
      ...baseTimestamps,
      objects: [
        {
          primitive: { shape: 'box', color: '#ff0000', roughness: '0.2' },
          transform: { position: [1, 2, 3] },
        },
      ],
    } as unknown as At3dSceneRecord;

    expect(() => normalizeAt3dScene(invalidScene)).toThrow(TypeError);
  });

  it('emits exclusivity errors, unknown shape/light warnings, and runtime feature info issues', () => {
    const record: At3dSceneRecord = {
      name: 'DiagnosticsScene',
      ...baseTimestamps,
      objects: [
        {
          name: 'Ambiguous',
          modelRef: 'at://did:plc:test/app.at3d.model/a',
          primitive: { shape: 'box', color: '#ffffff' },
          transform: {},
        },
        {
          name: 'Empty',
          transform: {},
        },
        {
          name: 'WeirdShape',
          primitive: { shape: 'hypercube', color: '#00ff00' },
          transform: {},
        },
        {
          name: 'ValidBox',
          primitive: { shape: 'box', color: '#112233' },
          transform: {},
        },
      ],
      lights: [
        { lightType: 'laser' },
        { lightType: 'directional', intensity: 2 },
      ],
      physics: { gravity: [0, -9.81, 0], collisionEnabled: true },
      audio: [
        {
          name: 'Ambience',
          source: {
            $type: 'blob',
            ref: { $link: 'blob-audio1' },
            mimeType: 'audio/ogg',
            size: 4096,
          },
        },
      ],
      portals: [
        {
          name: 'Lobby',
          uri: 'at://did:plc:test/app.at3d.scene/lobby',
          transform: { position: [0, 0, -5] },
        },
      ],
    };

    const normalized = normalizeAt3dScene(record);

    expect(normalized.entities).toHaveLength(1);
    expect(normalized.entities[0].name).toBe('ValidBox');
    expect(normalized.lights).toHaveLength(1);
    expect(normalized.lights[0].lightType).toBe('directional');
    expect(normalized.audioCount).toBe(1);
    expect(normalized.portalCount).toBe(1);
    expect(normalized.physics).toEqual({ gravity: [0, -9.81, 0], collisionEnabled: true });

    const byCode = new Map(normalized.issues.map((issue) => [issue.code, issue]));
    expect(byCode.get('OBJECT_AMBIGUOUS_SOURCE')?.severity).toBe('error');
    expect(byCode.get('OBJECT_MISSING_SOURCE')?.severity).toBe('error');
    expect(byCode.get('UNKNOWN_PRIMITIVE_SHAPE')?.severity).toBe('warning');
    expect(byCode.get('UNKNOWN_LIGHT_TYPE')?.severity).toBe('warning');
    expect(byCode.get('RUNTIME_PHYSICS_PRESENT')?.severity).toBe('info');
    expect(byCode.get('RUNTIME_AUDIO_PRESENT')?.severity).toBe('info');
    expect(byCode.get('RUNTIME_PORTALS_PRESENT')?.severity).toBe('info');
  });
});

describe('createAt3dBundle', () => {
  it('builds an end-to-end bundle from a buildGlb output and normalizes cleanly', async () => {
    const built = await buildGlb([
      {
        name: 'Pyramid',
        primitives: [
          {
            positions: new Float32Array([
              -1, 0, -1,
               1, 0, -1,
               0, 0,  1,
               0, 1.5, 0,
            ]),
            indices: new Uint16Array([
              0, 1, 2,
              0, 1, 3,
              1, 2, 3,
              2, 0, 3,
            ]),
            material: {
              name: 'Gold',
              baseColorFactor: [1, 0.84, 0.2, 1],
              metallicFactor: 0.95,
              roughnessFactor: 0.2,
            },
          },
        ],
      },
    ]);

    const expectedBlobKey = await computeBlobKey(built.glb);
    expect(expectedBlobKey).toMatch(/^blob-[0-9a-f]{64}$/);

    const bundle = await createAt3dBundle({
      did: 'did:plc:usegpu',
      sceneRkey: 'demo',
      name: 'Use.GPU Export Demo',
      description: 'Exported mesh + inline primitive + light',
      timestamp: '2026-12-11T04:00:00Z',
      models: [
        {
          rkey: 'pyramid-1',
          name: 'Pyramid',
          glb: built.glb,
          metadata: built.metadata,
          transform: { position: [0, 0.5, 0], rotation: [0, Math.PI / 4, 0], scale: [1, 1, 1] },
          license: 'cc0',
        },
      ],
      primitives: [
        {
          name: 'Pedestal',
          shape: 'cylinder',
          color: '#334455',
          roughness: 0.6,
          metalness: 0.1,
          transform: { position: [0, 0.25, 0], scale: [1.5, 0.5, 1.5] },
        },
      ],
      lights: [
        {
          lightType: 'directional',
          color: '#fff8e8',
          intensity: 2.25,
          transform: { position: [5, 10, 5] },
          castShadow: true,
        },
      ],
      spawnPoint: { position: [0, 1.6, 4] },
      bounds: built.bounds,
    });

    expect(bundle.sceneUri).toBe('at://did:plc:usegpu/app.at3d.scene/demo');

    const modelUri = 'at://did:plc:usegpu/app.at3d.model/pyramid-1';
    expect(Object.keys(bundle.models)).toEqual([modelUri]);

    const modelRecord = bundle.models[modelUri];
    expect(modelRecord.$type).toBe('app.at3d.model');
    expect(modelRecord.format).toBe('gltf');
    expect(modelRecord.data).toEqual({
      $type: 'app.at3d.model#gltfData',
      model: {
        $type: 'blob',
        ref: { $link: expectedBlobKey },
        mimeType: 'model/gltf-binary',
        size: built.glb.byteLength,
      },
    });
    expect(modelRecord.metadata?.triangleCount).toBe(4);
    expect(modelRecord.metadata?.boundingBox).toEqual({ x: 2, y: 1.5, z: 2 });
    expect(bundle.blobs[expectedBlobKey]).toBe(built.glb);

    const normalized = normalizeAt3dScene(bundle.scene);
    expect(normalized.issues).toEqual([]);
    expect(normalized.entities).toHaveLength(2);
    expect(normalized.entities[0].kind).toBe('model');
    expect(normalized.entities[1].kind).toBe('primitive');
    expect(normalized.lights[0].intensity).toBe(2.25);
  });
});
