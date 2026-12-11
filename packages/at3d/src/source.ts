/**
 * Local & static `At3dAssetSource` implementations and binary helpers.
 *
 * Defines the minimal `At3dAssetSource` seam (see `doc/at3d-resolver.md`) so
 * v1 renders in-memory `At3dBundle`s and pre-downloaded static manifests with
 * zero ATProto networking, while remaining drop-in compatible with a future
 * PDS / Jetstream resolver.
 */

import type {
  At3dBundle,
  At3dExternalData,
  At3dGltfData,
  At3dModelData,
  At3dModelRecord,
  At3dSceneRecord,
  AtUri,
} from './types';

export type ResolvedSceneAsset = {
  uri: AtUri;
  cid?: string;
  record: At3dSceneRecord;
};

export type ResolvedModelAsset = {
  uri: AtUri;
  cid?: string;
  record: At3dModelRecord;
  /** Binary `.glb` payload when `format === 'gltf'` (or pre-fetched external GLB). */
  glb?: Uint8Array;
  /** External model URL when `data` is `app.at3d.model#externalData`. */
  externalUrl?: string;
};

export type At3dAssetSource = {
  getScene(uri: AtUri): Promise<ResolvedSceneAsset>;
  getModel(uri: AtUri): Promise<ResolvedModelAsset>;
};

export type FetchResponseLike = {
  ok: boolean;
  status: number;
  statusText?: string;
  arrayBuffer(): Promise<ArrayBuffer>;
};

export type FetchLike = (input: string) => Promise<FetchResponseLike>;

export type StaticSceneEntry = {
  cid?: string;
  record: At3dSceneRecord;
};

export type StaticModelEntry = {
  cid?: string;
  record: At3dModelRecord;
  /** Inline binary `.glb` bytes (no network fetch performed). */
  glb?: Uint8Array;
  /** Static/local URL to fetch `.glb` bytes from on demand. */
  glbUrl?: string;
  /** Optional external model URL override. */
  externalUrl?: string;
};

export type StaticAssetManifest = {
  scenes: Record<AtUri, At3dSceneRecord | StaticSceneEntry>;
  models?: Record<AtUri, At3dModelRecord | StaticModelEntry>;
  /** Optional blob `$link` CID/key map to raw bytes or static URLs. */
  blobs?: Record<string, Uint8Array | string>;
};

function isGltfData(data: At3dModelData, format: string): data is At3dGltfData {
  return (
    (data.$type === 'app.at3d.model#gltfData' || (data.$type === undefined && format === 'gltf')) &&
    'model' in data
  );
}

function isExternalData(data: At3dModelData, format: string): data is At3dExternalData {
  return (
    (data.$type === 'app.at3d.model#externalData' ||
      (data.$type === undefined && format === 'external')) &&
    'uri' in data
  );
}

function isStaticSceneEntry(
  entry: At3dSceneRecord | StaticSceneEntry,
): entry is StaticSceneEntry {
  return 'record' in entry && typeof entry.record === 'object' && entry.record !== null;
}

function isStaticModelEntry(
  entry: At3dModelRecord | StaticModelEntry,
): entry is StaticModelEntry {
  return 'record' in entry && typeof entry.record === 'object' && entry.record !== null;
}

/**
 * Copy a `Uint8Array` (including subarrays with non-zero `byteOffset` or
 * shared backing buffers) into an exact-length standalone `ArrayBuffer`.
 *
 * `@use-gpu/gltf`'s `<GLTFData data={...}>` requires a true `ArrayBuffer`
 * instance matching the exact GLB byte range.
 */
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

/**
 * Synchronously resolve a referenced `app.at3d.model` from an in-memory
 * `At3dBundle`, attaching binary `.glb` bytes from `bundle.blobs` for
 * `gltfData` records or `externalUrl` for `externalData` records.
 */
export function resolveBundleModel(
  bundle: At3dBundle,
  modelRef: AtUri,
): ResolvedModelAsset | null {
  const record = bundle.models[modelRef];
  if (!record) return null;

  let glb: Uint8Array | undefined;
  let externalUrl: string | undefined;

  if (isGltfData(record.data, record.format)) {
    const link = record.data.model?.ref?.$link;
    if (link && bundle.blobs[link]) {
      glb = bundle.blobs[link];
    }
  } else if (isExternalData(record.data, record.format)) {
    externalUrl = record.data.uri;
  }

  return {
    uri: modelRef,
    record,
    ...(glb !== undefined ? { glb } : {}),
    ...(externalUrl !== undefined ? { externalUrl } : {}),
  };
}

/**
 * Wrap an in-memory `At3dBundle` behind the async `At3dAssetSource` interface.
 */
export function createBundleAssetSource(bundle: At3dBundle): At3dAssetSource {
  return {
    async getScene(uri: AtUri): Promise<ResolvedSceneAsset> {
      if (uri !== bundle.sceneUri) {
        throw new Error(`Scene not found in bundle: ${uri}`);
      }
      return {
        uri: bundle.sceneUri,
        record: bundle.scene,
      };
    },

    async getModel(uri: AtUri): Promise<ResolvedModelAsset> {
      const resolved = resolveBundleModel(bundle, uri);
      if (!resolved) {
        throw new Error(`Model not found in bundle: ${uri}`);
      }
      return resolved;
    },
  };
}

async function fetchGlbBytes(url: string, fetchFn?: FetchLike): Promise<Uint8Array> {
  const fetcher: FetchLike | undefined =
    fetchFn ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined);

  if (!fetcher) {
    throw new Error(`Cannot fetch "${url}": no fetch implementation available.`);
  }

  const response = await fetcher(url);
  if (!response.ok) {
    const detail = response.statusText ? `${response.status} ${response.statusText}` : `${response.status}`;
    throw new Error(`Failed to fetch GLB asset "${url}": ${detail}`);
  }

  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Create an `At3dAssetSource` backed by a pre-downloaded static manifest of
 * `app.at3d.scene` / `app.at3d.model` JSON records and local `.glb` bytes or URLs.
 *
 * `fetchFn` (defaulting to `globalThis.fetch`) is only invoked when resolving
 * a model whose payload is referenced by `glbUrl` (or a URL string in `blobs`).
 */
export function createStaticAssetSource(
  manifest: StaticAssetManifest,
  fetchFn?: FetchLike,
): At3dAssetSource {
  return {
    async getScene(uri: AtUri): Promise<ResolvedSceneAsset> {
      const raw = manifest.scenes[uri];
      if (!raw) {
        throw new Error(`Scene not found in static manifest: ${uri}`);
      }
      if (isStaticSceneEntry(raw)) {
        return {
          uri,
          ...(raw.cid !== undefined ? { cid: raw.cid } : {}),
          record: raw.record,
        };
      }
      return { uri, record: raw };
    },

    async getModel(uri: AtUri): Promise<ResolvedModelAsset> {
      const raw = manifest.models?.[uri];
      if (!raw) {
        throw new Error(`Model not found in static manifest: ${uri}`);
      }

      const entry: StaticModelEntry = isStaticModelEntry(raw) ? raw : { record: raw };
      const { record, cid } = entry;

      let glb = entry.glb;
      let externalUrl = entry.externalUrl;

      if (!glb && entry.glbUrl) {
        glb = await fetchGlbBytes(entry.glbUrl, fetchFn);
      } else if (!glb && isGltfData(record.data, record.format) && manifest.blobs) {
        const link = record.data.model?.ref?.$link;
        const blobEntry = link ? manifest.blobs[link] : undefined;
        if (blobEntry instanceof Uint8Array) {
          glb = blobEntry;
        } else if (typeof blobEntry === 'string') {
          glb = await fetchGlbBytes(blobEntry, fetchFn);
        }
      }

      if (!externalUrl && isExternalData(record.data, record.format)) {
        externalUrl = record.data.uri;
      }

      return {
        uri,
        ...(cid !== undefined ? { cid } : {}),
        record,
        ...(glb !== undefined ? { glb } : {}),
        ...(externalUrl !== undefined ? { externalUrl } : {}),
      };
    },
  };
}
