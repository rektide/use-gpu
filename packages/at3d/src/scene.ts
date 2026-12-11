/**
 * `app.at3d.scene` normalizer & portable `At3dBundle` builder.
 *
 * Bridges ATProto `app.at3d.*` wire records (using finite JSON `number` values
 * per `at3d.app`'s schemas and Bryan Newbold's `number` proposal) and the
 * renderer-facing `NormalizedScene` IR used by Use.GPU, while emitting
 * structured `CompatibilityIssue` diagnostics for invalid/ambiguous definitions
 * and non-render runtime features.
 */

import {
  decodeNumber,
  decodeVec3,
  encodeVec3,
  encodeVec3Object,
  normalizeFiniteNumber,
} from './numeric';
import type { NumberEncodeOptions } from './numeric';
import type {
  At3dBundle,
  At3dInlinePrimitive,
  At3dLicense,
  At3dLightType,
  At3dModelMetadata,
  At3dModelRecord,
  At3dObjectPhysics,
  At3dPrimitiveShape,
  At3dSceneLight,
  At3dSceneObject,
  At3dSceneRecord,
  At3dSkyboxConfig,
  At3dTransform,
  AtProtoBlobRef,
  AtUri,
  CompatibilityIssue,
  IsoDatetime,
  NormalizedLightEntity,
  NormalizedScene,
  NormalizedSceneEntity,
  NormalizedTransform,
  Vec3,
} from './types';

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

export const KNOWN_PRIMITIVE_SHAPES: ReadonlySet<At3dPrimitiveShape> = new Set([
  'box',
  'sphere',
  'cylinder',
  'cone',
  'torus',
  'capsule',
  'plane',
]);

export const KNOWN_LIGHT_TYPES: ReadonlySet<At3dLightType> = new Set([
  'point',
  'spot',
  'directional',
  'ambient',
  'hemisphere',
]);

/** Convert radians (`app.at3d.scene` convention) to degrees (Use.GPU `composeTransform`). */
export function radiansToDegrees(rad: number): number {
  const n = normalizeFiniteNumber(rad) * RAD_TO_DEG;
  return Object.is(n, -0) ? 0 : n;
}

/** Convert degrees (Use.GPU `composeTransform`) to radians (`app.at3d.scene` convention). */
export function degreesToRadians(deg: number): number {
  const n = normalizeFiniteNumber(deg) * DEG_TO_RAD;
  return Object.is(n, -0) ? 0 : n;
}

function normalizeTransform(transform: At3dTransform | undefined): NormalizedTransform {
  const position: Vec3 =
    transform?.position !== undefined ? decodeVec3(transform.position) : [0, 0, 0];
  const rotationRad: Vec3 =
    transform?.rotation !== undefined ? decodeVec3(transform.rotation) : [0, 0, 0];
  const scale: Vec3 =
    transform?.scale !== undefined ? decodeVec3(transform.scale) : [1, 1, 1];

  const rotationDeg: Vec3 = [
    radiansToDegrees(rotationRad[0]),
    radiansToDegrees(rotationRad[1]),
    radiansToDegrees(rotationRad[2]),
  ];

  return {
    position,
    rotationRad,
    rotationDeg,
    scale,
  };
}

function isKnownPrimitiveShape(shape: string): shape is At3dPrimitiveShape {
  return KNOWN_PRIMITIVE_SHAPES.has(shape as At3dPrimitiveShape);
}

function isKnownLightType(lightType: string): lightType is At3dLightType {
  return KNOWN_LIGHT_TYPES.has(lightType as At3dLightType);
}

/**
 * Normalize an `app.at3d.scene` wire record into the renderer-facing
 * `NormalizedScene` IR with validated finite numbers, resolved units, schema
 * defaults, and structured compatibility diagnostics.
 */
export function normalizeAt3dScene(record: At3dSceneRecord): NormalizedScene {
  const issues: CompatibilityIssue[] = [];
  const entities: NormalizedSceneEntity[] = [];
  const lights: NormalizedLightEntity[] = [];

  const rawObjects = record.objects ?? [];
  let hasObjectPhysics = false;

  for (let i = 0; i < rawObjects.length; i++) {
    const obj = rawObjects[i];
    const path = `objects[${i}]`;
    const hasModelRef = typeof obj.modelRef === 'string' && obj.modelRef.length > 0;
    const hasPrimitive = obj.primitive !== undefined && obj.primitive !== null;

    if (hasModelRef && hasPrimitive) {
      issues.push({
        severity: 'error',
        code: 'OBJECT_AMBIGUOUS_SOURCE',
        path,
        message: `Scene object ${path} specifies both "modelRef" and inline "primitive"; these fields are mutually exclusive.`,
      });
      continue;
    }

    if (!hasModelRef && !hasPrimitive) {
      issues.push({
        severity: 'error',
        code: 'OBJECT_MISSING_SOURCE',
        path,
        message: `Scene object ${path} must specify either "modelRef" or inline "primitive".`,
      });
      continue;
    }

    const transform = normalizeTransform(obj.transform);
    const visible = obj.visible ?? true;
    const physics: At3dObjectPhysics = obj.physics ?? 'none';
    if (physics !== 'none') {
      hasObjectPhysics = true;
    }

    if (hasModelRef) {
      entities.push({
        kind: 'model',
        id: `object-${i}`,
        ...(obj.name !== undefined ? { name: obj.name } : {}),
        modelRef: obj.modelRef!,
        transform,
        visible,
        physics,
      });
      continue;
    }

    const prim = obj.primitive!;
    if (!isKnownPrimitiveShape(prim.shape)) {
      issues.push({
        severity: 'warning',
        code: 'UNKNOWN_PRIMITIVE_SHAPE',
        path: `${path}.primitive.shape`,
        message: `Unknown inline primitive shape "${String(prim.shape)}" at ${path}; skipping object.`,
      });
      continue;
    }

    entities.push({
      kind: 'primitive',
      id: `object-${i}`,
      ...(obj.name !== undefined ? { name: obj.name } : {}),
      shape: prim.shape,
      material: {
        color: prim.color || '#ffffff',
        roughness: prim.roughness !== undefined ? decodeNumber(prim.roughness) : 0.5,
        metalness: prim.metalness !== undefined ? decodeNumber(prim.metalness) : 0,
        opacity: prim.opacity !== undefined ? decodeNumber(prim.opacity) : 1,
      },
      transform,
      visible,
      physics,
    });
  }

  const rawLights = record.lights ?? [];
  for (let i = 0; i < rawLights.length; i++) {
    const light = rawLights[i];
    const path = `lights[${i}]`;

    if (!isKnownLightType(light.lightType)) {
      issues.push({
        severity: 'warning',
        code: 'UNKNOWN_LIGHT_TYPE',
        path: `${path}.lightType`,
        message: `Unknown light type "${String(light.lightType)}" at ${path}; skipping light.`,
      });
      continue;
    }

    lights.push({
      kind: 'light',
      id: `light-${i}`,
      lightType: light.lightType,
      color: light.color ?? '#ffffff',
      intensity: light.intensity !== undefined ? decodeNumber(light.intensity) : 1,
      transform: normalizeTransform(light.transform),
      castShadow: light.castShadow ?? false,
      range: light.range !== undefined ? decodeNumber(light.range) : 0,
      angle: light.angle !== undefined ? decodeNumber(light.angle) : Math.PI / 4,
    });
  }

  const spawnPoint = normalizeTransform(record.spawnPoint);

  let bounds: { min: Vec3; max: Vec3 } | undefined;
  if (record.bounds) {
    bounds = {
      min: record.bounds.min !== undefined ? decodeVec3(record.bounds.min) : [0, 0, 0],
      max: record.bounds.max !== undefined ? decodeVec3(record.bounds.max) : [0, 0, 0],
    };
  }

  let physics: { gravity: Vec3; collisionEnabled: boolean } | undefined;
  if (record.physics) {
    physics = {
      gravity:
        record.physics.gravity !== undefined ? decodeVec3(record.physics.gravity) : [0, -9.81, 0],
      collisionEnabled: record.physics.collisionEnabled ?? true,
    };
    issues.push({
      severity: 'info',
      code: 'RUNTIME_PHYSICS_PRESENT',
      path: 'physics',
      message:
        'Scene includes physics configuration, which is preserved in metadata but not simulated by the renderer.',
    });
  } else if (hasObjectPhysics) {
    issues.push({
      severity: 'info',
      code: 'RUNTIME_PHYSICS_PRESENT',
      path: 'objects',
      message:
        'One or more scene objects declare physics modes, which are preserved in metadata but not simulated by the renderer.',
    });
  }

  const audioCount = record.audio?.length ?? 0;
  if (audioCount > 0) {
    issues.push({
      severity: 'info',
      code: 'RUNTIME_AUDIO_PRESENT',
      path: 'audio',
      message: `Scene includes ${audioCount} audio source(s), which are not played by the static geometry renderer.`,
    });
  }

  const portalCount = record.portals?.length ?? 0;
  if (portalCount > 0) {
    issues.push({
      severity: 'info',
      code: 'RUNTIME_PORTALS_PRESENT',
      path: 'portals',
      message: `Scene includes ${portalCount} portal(s), which are not activated by the static geometry renderer.`,
    });
  }

  return {
    name: record.name,
    ...(record.description !== undefined ? { description: record.description } : {}),
    entities,
    lights,
    ...(record.skybox ? { skybox: { ...record.skybox } } : {}),
    spawnPoint,
    ...(bounds ? { bounds } : {}),
    ...(physics ? { physics } : {}),
    audioCount,
    portalCount,
    tags: record.tags ? [...record.tags] : [],
    ...(record.license !== undefined ? { license: record.license } : {}),
    issues,
  };
}

// ---------------------------------------------------------------------------
// Deterministic content-derived blob hashing (SubtleCrypto + pure-TS SHA-256)
// ---------------------------------------------------------------------------

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Pure(bytes: Uint8Array): Uint8Array {
  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const hiBits = Math.floor(bitLen / 0x100000000);
  const loBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, hiBits, false);
  view.setUint32(paddedLen - 4, loBits, false);

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/** Compute lowercase hex SHA-256 digest using Web Crypto `SubtleCrypto` with pure-TS fallback. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await subtle.digest('SHA-256', copy.buffer);
    return bytesToHex(new Uint8Array(digest));
  }
  return bytesToHex(sha256Pure(bytes));
}

/** Deterministic content-derived blob key (`blob-<sha256>`). */
export async function computeBlobKey(bytes: Uint8Array): Promise<string> {
  return `blob-${await sha256Hex(bytes)}`;
}

// ---------------------------------------------------------------------------
// At3dBundle builder
// ---------------------------------------------------------------------------

export type BundleTransformInput = {
  position?: Vec3;
  /** Euler rotation in radians */
  rotation?: Vec3;
  scale?: Vec3;
};

export type BundleModelInput = {
  /** Optional record key (`rkey`) for `at://<did>/app.at3d.model/<rkey>`. */
  rkey?: string;
  name: string;
  description?: string;
  /** Binary `.glb` asset bytes (e.g. from `buildGlb().glb`). */
  glb: Uint8Array;
  /** Optional model metadata (e.g. from `buildGlb().metadata`). */
  metadata?: At3dModelMetadata;
  license?: At3dLicense;
  tags?: string[];
  /** Placement transform in the scene. */
  transform?: BundleTransformInput;
  /** Optional scene object name (defaults to `name`). */
  objectName?: string;
  visible?: boolean;
  physics?: At3dObjectPhysics;
};

export type BundlePrimitiveInput = {
  name?: string;
  shape: At3dPrimitiveShape;
  color: string;
  roughness?: number;
  metalness?: number;
  opacity?: number;
  transform?: BundleTransformInput;
  visible?: boolean;
  physics?: At3dObjectPhysics;
};

export type BundleLightInput = {
  lightType: At3dLightType;
  color?: string;
  intensity?: number;
  transform?: BundleTransformInput;
  castShadow?: boolean;
  range?: number;
  angle?: number;
};

export type CreateAt3dBundleInput = {
  /** DID owning the generated records (defaults to `'did:plc:local'`). */
  did?: string;
  /** Scene record key (defaults to `'main'`). */
  sceneRkey?: string;
  /** Optional numeric rounding options. */
  encodeOptions?: NumberEncodeOptions;
  name: string;
  description?: string;
  models?: BundleModelInput[];
  primitives?: BundlePrimitiveInput[];
  lights?: BundleLightInput[];
  skybox?: At3dSkyboxConfig;
  physics?: { gravity?: Vec3; collisionEnabled?: boolean };
  bounds?: { min?: Vec3; max?: Vec3 };
  spawnPoint?: BundleTransformInput;
  tags?: string[];
  license?: At3dLicense;
  /** ISO-8601 timestamp for `createdAt` / `updatedAt` (defaults to current time). */
  timestamp?: IsoDatetime;
};

function sanitizeRkey(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._:~-]/g, '-');
  return cleaned.length > 0 ? cleaned : 'record';
}

function encodeTransform(
  input: BundleTransformInput | undefined,
  options?: NumberEncodeOptions,
): At3dTransform {
  return {
    position: encodeVec3(input?.position ?? [0, 0, 0], options),
    rotation: encodeVec3(input?.rotation ?? [0, 0, 0], options),
    scale: encodeVec3(input?.scale ?? [1, 1, 1], options),
  };
}

function encodeModelMetadata(
  metadata: At3dModelMetadata,
  options?: NumberEncodeOptions,
): At3dModelMetadata {
  const { boundingBox, ...rest } = metadata;
  return {
    ...rest,
    ...(boundingBox ? { boundingBox: encodeVec3Object(boundingBox, options) } : {}),
  };
}

/**
 * Build a portable `At3dBundle` tying together `app.at3d.scene`, referenced
 * `app.at3d.model` records, and binary `.glb` blobs.
 */
export async function createAt3dBundle(input: CreateAt3dBundleInput): Promise<At3dBundle> {
  const did = input.did ?? 'did:plc:local';
  const sceneRkey = sanitizeRkey(input.sceneRkey ?? 'main');
  const sceneUri: AtUri = `at://${did}/app.at3d.scene/${sceneRkey}`;
  const encodeOpts = input.encodeOptions;
  const timestamp = input.timestamp ?? new Date().toISOString();

  const objects: At3dSceneObject[] = [];
  const models: Record<AtUri, At3dModelRecord> = {};
  const blobs: Record<string, Uint8Array> = {};

  const inputModels = input.models ?? [];
  for (let i = 0; i < inputModels.length; i++) {
    const modelInput = inputModels[i];
    const hashHex = await sha256Hex(modelInput.glb);
    const blobKey = `blob-${hashHex}`;
    blobs[blobKey] = modelInput.glb;

    const blobRef: AtProtoBlobRef = {
      $type: 'blob',
      ref: { $link: blobKey },
      mimeType: 'model/gltf-binary',
      size: modelInput.glb.byteLength,
    };

    const rkey = sanitizeRkey(modelInput.rkey ?? `model-${i}-${hashHex.slice(0, 12)}`);
    const modelUri: AtUri = `at://${did}/app.at3d.model/${rkey}`;

    models[modelUri] = {
      $type: 'app.at3d.model',
      name: modelInput.name,
      ...(modelInput.description !== undefined ? { description: modelInput.description } : {}),
      format: 'gltf',
      data: {
        $type: 'app.at3d.model#gltfData',
        model: blobRef,
      },
      ...(modelInput.metadata
        ? { metadata: encodeModelMetadata(modelInput.metadata, encodeOpts) }
        : {}),
      ...(modelInput.license !== undefined ? { license: modelInput.license } : {}),
      ...(modelInput.tags ? { tags: [...modelInput.tags] } : {}),
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    objects.push({
      name: modelInput.objectName ?? modelInput.name,
      modelRef: modelUri,
      transform: encodeTransform(modelInput.transform, encodeOpts),
      ...(modelInput.visible !== undefined ? { visible: modelInput.visible } : {}),
      ...(modelInput.physics !== undefined ? { physics: modelInput.physics } : {}),
    });
  }

  for (const primInput of input.primitives ?? []) {
    const primitive: At3dInlinePrimitive = {
      shape: primInput.shape,
      color: primInput.color,
      ...(primInput.roughness !== undefined
        ? { roughness: normalizeFiniteNumber(primInput.roughness, encodeOpts) }
        : {}),
      ...(primInput.metalness !== undefined
        ? { metalness: normalizeFiniteNumber(primInput.metalness, encodeOpts) }
        : {}),
      ...(primInput.opacity !== undefined
        ? { opacity: normalizeFiniteNumber(primInput.opacity, encodeOpts) }
        : {}),
    };

    objects.push({
      ...(primInput.name !== undefined ? { name: primInput.name } : {}),
      primitive,
      transform: encodeTransform(primInput.transform, encodeOpts),
      ...(primInput.visible !== undefined ? { visible: primInput.visible } : {}),
      ...(primInput.physics !== undefined ? { physics: primInput.physics } : {}),
    });
  }

  const lights: At3dSceneLight[] | undefined = input.lights?.map((l) => ({
    lightType: l.lightType,
    ...(l.color !== undefined ? { color: l.color } : {}),
    ...(l.intensity !== undefined
      ? { intensity: normalizeFiniteNumber(l.intensity, encodeOpts) }
      : {}),
    ...(l.transform ? { transform: encodeTransform(l.transform, encodeOpts) } : {}),
    ...(l.castShadow !== undefined ? { castShadow: l.castShadow } : {}),
    ...(l.range !== undefined ? { range: normalizeFiniteNumber(l.range, encodeOpts) } : {}),
    ...(l.angle !== undefined ? { angle: normalizeFiniteNumber(l.angle, encodeOpts) } : {}),
  }));

  const scene: At3dSceneRecord = {
    $type: 'app.at3d.scene',
    name: input.name,
    ...(input.description !== undefined ? { description: input.description } : {}),
    objects,
    ...(lights ? { lights } : {}),
    ...(input.skybox ? { skybox: { ...input.skybox } } : {}),
    ...(input.physics
      ? {
          physics: {
            ...(input.physics.gravity
              ? { gravity: encodeVec3(input.physics.gravity, encodeOpts) }
              : {}),
            ...(input.physics.collisionEnabled !== undefined
              ? { collisionEnabled: input.physics.collisionEnabled }
              : {}),
          },
        }
      : {}),
    ...(input.bounds
      ? {
          bounds: {
            ...(input.bounds.min ? { min: encodeVec3(input.bounds.min, encodeOpts) } : {}),
            ...(input.bounds.max ? { max: encodeVec3(input.bounds.max, encodeOpts) } : {}),
          },
        }
      : {}),
    ...(input.spawnPoint ? { spawnPoint: encodeTransform(input.spawnPoint, encodeOpts) } : {}),
    ...(input.tags ? { tags: [...input.tags] } : {}),
    ...(input.license !== undefined ? { license: input.license } : {}),
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  return {
    sceneUri,
    scene,
    models,
    blobs,
  };
}
