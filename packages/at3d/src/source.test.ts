import { describe, expect, it, vi } from 'vitest';
import { buildGlb } from './glb';
import { createAt3dBundle } from './scene';
import {
  createBundleAssetSource,
  createStaticAssetSource,
  resolveBundleModel,
  toArrayBuffer,
} from './source';
import type { At3dBundle, At3dModelRecord, At3dSceneRecord } from './types';

const TIMESTAMPS = {
  createdAt: '2026-12-11T00:00:00Z',
  updatedAt: '2026-12-11T00:00:00Z',
};

describe('toArrayBuffer', () => {
  it('returns an exact-length standalone ArrayBuffer for slices with non-zero byteOffset', () => {
    const backing = new Uint8Array([10, 20, 30, 40, 50, 60]);
    const slice = backing.subarray(2, 5); // [30, 40, 50]

    const buf = toArrayBuffer(slice);
    expect(buf).toBeInstanceOf(ArrayBuffer);
    expect(buf.byteLength).toBe(3);
    expect(Array.from(new Uint8Array(buf))).toEqual([30, 40, 50]);

    // Mutating original does not mutate the detached ArrayBuffer copy.
    backing[2] = 99;
    expect(new Uint8Array(buf)[0]).toBe(30);
  });
});

describe('resolveBundleModel & createBundleAssetSource', () => {
  it('resolves gltfData blobs and externalData URIs from an At3dBundle', async () => {
    const built = await buildGlb([
      {
        name: 'Tri',
        primitives: [
          {
            positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          },
        ],
      },
    ]);

    const bundle = await createAt3dBundle({
      did: 'did:plc:test',
      sceneRkey: 'gallery',
      name: 'Gallery',
      timestamp: TIMESTAMPS.createdAt,
      models: [
        {
          rkey: 'tri',
          name: 'Tri',
          glb: built.glb,
        },
      ],
    });

    const externalUri = 'at://did:plc:test/app.at3d.model/ext';
    const externalRecord: At3dModelRecord = {
      $type: 'app.at3d.model',
      name: 'External Sculpture',
      format: 'external',
      data: {
        $type: 'app.at3d.model#externalData',
        uri: 'https://example.org/models/sculpture.glb',
        mimeType: 'model/gltf-binary',
      },
      ...TIMESTAMPS,
    };

    const missingBlobUri = 'at://did:plc:test/app.at3d.model/missing-blob';
    const missingBlobRecord: At3dModelRecord = {
      $type: 'app.at3d.model',
      name: 'Missing Blob',
      format: 'gltf',
      data: {
        $type: 'app.at3d.model#gltfData',
        model: {
          $type: 'blob',
          ref: { $link: 'blob-nonexistent' },
          mimeType: 'model/gltf-binary',
          size: 16,
        },
      },
      ...TIMESTAMPS,
    };

    const extendedBundle: At3dBundle = {
      ...bundle,
      models: {
        ...bundle.models,
        [externalUri]: externalRecord,
        [missingBlobUri]: missingBlobRecord,
      },
    };

    const triUri = 'at://did:plc:test/app.at3d.model/tri';
    const resolvedTri = resolveBundleModel(extendedBundle, triUri);
    expect(resolvedTri?.uri).toBe(triUri);
    expect(resolvedTri?.glb).toBe(built.glb);
    expect(resolvedTri?.externalUrl).toBeUndefined();

    const resolvedExt = resolveBundleModel(extendedBundle, externalUri);
    expect(resolvedExt?.externalUrl).toBe('https://example.org/models/sculpture.glb');
    expect(resolvedExt?.glb).toBeUndefined();

    const resolvedMissingBlob = resolveBundleModel(extendedBundle, missingBlobUri);
    expect(resolvedMissingBlob?.record).toBe(missingBlobRecord);
    expect(resolvedMissingBlob?.glb).toBeUndefined();

    expect(resolveBundleModel(extendedBundle, 'at://did:plc:test/app.at3d.model/nope')).toBeNull();

    const source = createBundleAssetSource(extendedBundle);
    const sceneAsset = await source.getScene(extendedBundle.sceneUri);
    expect(sceneAsset.uri).toBe(extendedBundle.sceneUri);
    expect(sceneAsset.record).toBe(extendedBundle.scene);

    const modelAsset = await source.getModel(triUri);
    expect(modelAsset.glb).toBe(built.glb);

    await expect(source.getScene('at://did:plc:other/app.at3d.scene/x')).rejects.toThrow(
      /Scene not found/,
    );
    await expect(source.getModel('at://did:plc:other/app.at3d.model/x')).rejects.toThrow(
      /Model not found/,
    );
  });
});

describe('createStaticAssetSource', () => {
  const sceneUri = 'at://did:plc:sample/app.at3d.scene/main';
  const sceneRecord: At3dSceneRecord = {
    $type: 'app.at3d.scene',
    name: 'Static Sample',
    objects: [],
    ...TIMESTAMPS,
  };

  const inlineModelUri = 'at://did:plc:sample/app.at3d.model/inline';
  const urlModelUri = 'at://did:plc:sample/app.at3d.model/fetched';
  const blobUrlModelUri = 'at://did:plc:sample/app.at3d.model/blob-url';
  const extModelUri = 'at://did:plc:sample/app.at3d.model/external';

  const makeModelRecord = (name: string, link: string): At3dModelRecord => ({
    $type: 'app.at3d.model',
    name,
    format: 'gltf',
    data: {
      $type: 'app.at3d.model#gltfData',
      model: {
        $type: 'blob',
        ref: { $link: link },
        mimeType: 'model/gltf-binary',
        size: 4,
      },
    },
    ...TIMESTAMPS,
  });

  it('resolves inline glb without fetching, fetches glbUrl and blob URLs via fetchFn, and handles externalData', async () => {
    const inlineBytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46]);
    const fetchedBytes = new Uint8Array([1, 2, 3, 4, 5]);
    const blobFetchedBytes = new Uint8Array([9, 8, 7]);

    const fetchFn = vi.fn(async (url: string) => {
      if (url === '/samples/fetched.glb') {
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => toArrayBuffer(fetchedBytes),
        };
      }
      if (url === '/samples/blob-cid.glb') {
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => toArrayBuffer(blobFetchedBytes),
        };
      }
      return {
        ok: false,
        status: 404,
        statusText: 'Not Found',
        arrayBuffer: async () => new ArrayBuffer(0),
      };
    });

    const source = createStaticAssetSource(
      {
        scenes: {
          [sceneUri]: { cid: 'bafyscene', record: sceneRecord },
        },
        models: {
          [inlineModelUri]: {
            cid: 'bafyinline',
            record: makeModelRecord('Inline', 'cid-inline'),
            glb: inlineBytes,
          },
          [urlModelUri]: {
            record: makeModelRecord('Fetched', 'cid-fetched'),
            glbUrl: '/samples/fetched.glb',
          },
          [blobUrlModelUri]: makeModelRecord('BlobURL', 'cid-blob-url'),
          [extModelUri]: {
            $type: 'app.at3d.model',
            name: 'Ext',
            format: 'external',
            data: {
              $type: 'app.at3d.model#externalData',
              uri: 'https://cdn.example.org/ext.glb',
            },
            ...TIMESTAMPS,
          },
        },
        blobs: {
          'cid-blob-url': '/samples/blob-cid.glb',
        },
      },
      fetchFn,
    );

    const scene = await source.getScene(sceneUri);
    expect(scene.cid).toBe('bafyscene');
    expect(scene.record.name).toBe('Static Sample');

    const inlineAsset = await source.getModel(inlineModelUri);
    expect(inlineAsset.cid).toBe('bafyinline');
    expect(inlineAsset.glb).toBe(inlineBytes);
    expect(fetchFn).not.toHaveBeenCalled();

    const urlAsset = await source.getModel(urlModelUri);
    expect(Array.from(urlAsset.glb ?? [])).toEqual([1, 2, 3, 4, 5]);
    expect(fetchFn).toHaveBeenCalledWith('/samples/fetched.glb');

    const blobAsset = await source.getModel(blobUrlModelUri);
    expect(Array.from(blobAsset.glb ?? [])).toEqual([9, 8, 7]);
    expect(fetchFn).toHaveBeenCalledWith('/samples/blob-cid.glb');

    const extAsset = await source.getModel(extModelUri);
    expect(extAsset.externalUrl).toBe('https://cdn.example.org/ext.glb');
    expect(extAsset.glb).toBeUndefined();
  });

  it('throws descriptive errors for missing entries or failed fetches', async () => {
    const failingFetch = vi.fn(async () => ({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      arrayBuffer: async () => new ArrayBuffer(0),
    }));

    const brokenUri = 'at://did:plc:sample/app.at3d.model/broken';
    const source = createStaticAssetSource(
      {
        scenes: { [sceneUri]: sceneRecord },
        models: {
          [brokenUri]: {
            record: makeModelRecord('Broken', 'cid-broken'),
            glbUrl: '/samples/broken.glb',
          },
        },
      },
      failingFetch,
    );

    await expect(source.getScene('at://did:plc:sample/app.at3d.scene/missing')).rejects.toThrow(
      /Scene not found/,
    );
    await expect(source.getModel('at://did:plc:sample/app.at3d.model/missing')).rejects.toThrow(
      /Model not found/,
    );
    await expect(source.getModel(brokenUri)).rejects.toThrow(/500 Internal Server Error/);
  });
});
