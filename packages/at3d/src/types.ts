/**
 * AT Protocol 3D (`app.at3d.*`) TypeScript types & normalized renderer IR.
 *
 * Wire record shapes follow the first-party draft lexicons published at:
 * - https://at3d.app/lexicons/app/at3d/scene.json
 * - https://at3d.app/lexicons/app/at3d/model.json
 * - https://at3d.app/lexicons/app/at3d/avatar.json
 *
 * Numeric fields use finite JSON `number` values per the `at3d.app` draft
 * schemas and Bryan Newbold's ATProto `number` proposal (see `numeric.ts`).
 */

/** Numeric 3-tuple. */
export type Vec3 = [number, number, number];

/** Numeric 2-tuple. */
export type Vec2 = [number, number];

/** AT Protocol blob reference (DAG-JSON representation). */
export type AtProtoBlobRef = {
  $type: 'blob';
  ref: {
    $link: string;
  };
  mimeType: string;
  size: number;
};

/** AT Protocol URI string (`at://did/collection/rkey`). */
export type AtUri = string;

/** ISO-8601 datetime string. */
export type IsoDatetime = string;

/** Known license values across `app.at3d.scene` and `app.at3d.model`. */
export type At3dLicense =
  | 'cc0'
  | 'cc-by'
  | 'cc-by-sa'
  | 'cc-by-nc'
  | 'cc-by-nc-sa'
  | 'proprietary'
  | 'game-specific'
  | (string & {});

// ---------------------------------------------------------------------------
// app.at3d.scene
// ---------------------------------------------------------------------------

export type At3dTransform = {
  /** [x, y, z] world position */
  position?: Vec3;
  /** [x, y, z] Euler rotation in radians */
  rotation?: Vec3;
  /** [x, y, z] scale factors */
  scale?: Vec3;
};

export type At3dPrimitiveShape =
  | 'box'
  | 'sphere'
  | 'cylinder'
  | 'cone'
  | 'torus'
  | 'capsule'
  | 'plane';

export type At3dInlinePrimitive = {
  shape: At3dPrimitiveShape | (string & {});
  /** Hex color (e.g. '#ff5522') */
  color: string;
  /** Material roughness (0 = mirror, 1 = matte) */
  roughness?: number;
  /** Material metalness (0 = dielectric, 1 = metal) */
  metalness?: number;
  /** Opacity (0 = transparent, 1 = opaque) */
  opacity?: number;
};

export type At3dObjectPhysics = 'static' | 'dynamic' | 'kinematic' | 'none' | (string & {});

export type At3dSceneObject = {
  name?: string;
  /** AT URI to an `app.at3d.model` record */
  modelRef?: AtUri;
  /** Inline primitive shape (if not referencing a model) */
  primitive?: At3dInlinePrimitive;
  transform: At3dTransform;
  physics?: At3dObjectPhysics;
  /** Default true */
  visible?: boolean;
};

export type At3dLightType = 'point' | 'spot' | 'directional' | 'ambient' | 'hemisphere';

export type At3dSceneLight = {
  lightType: At3dLightType | (string & {});
  /** Hex color */
  color?: string;
  intensity?: number;
  transform?: At3dTransform;
  castShadow?: boolean;
  /** Maximum range for point/spot lights (0 = infinite) */
  range?: number;
  /** Cone angle for spot lights (radians) */
  angle?: number;
};

export type At3dSkyboxPreset = 'day' | 'night' | 'sunset' | 'dawn' | 'overcast' | 'space';

export type At3dSkyboxConfig = {
  preset?: At3dSkyboxPreset | (string & {});
  /** Solid background color (hex) */
  color?: string;
  cubemap?: AtProtoBlobRef;
};

export type At3dPhysicsConfig = {
  /** [x, y, z] gravity vector (default [0, -9.81, 0]) */
  gravity?: Vec3;
  /** Default true */
  collisionEnabled?: boolean;
};

export type At3dScenePortal = {
  name?: string;
  uri: string;
  worldRef?: AtUri;
  transform: At3dTransform;
  /** [width, height] in meters */
  size?: Vec2;
  /** Portal glow color (hex) */
  color?: string;
};

export type At3dSceneAudio = {
  name?: string;
  source: AtProtoBlobRef;
  transform?: At3dTransform;
  /** Playback volume (0-1) */
  volume?: number;
  loop?: boolean;
  spatial?: boolean;
  /** Maximum audible range in meters (0 = infinite) */
  range?: number;
  autoplay?: boolean;
};

export type At3dSceneBounds = {
  min?: Vec3;
  max?: Vec3;
};

export type At3dSceneRecord = {
  $type?: 'app.at3d.scene';
  name: string;
  description?: string;
  objects?: At3dSceneObject[];
  lights?: At3dSceneLight[];
  audio?: At3dSceneAudio[];
  portals?: At3dScenePortal[];
  skybox?: At3dSkyboxConfig;
  physics?: At3dPhysicsConfig;
  bounds?: At3dSceneBounds;
  spawnPoint?: At3dTransform;
  tags?: string[];
  thumbnail?: AtProtoBlobRef;
  license?: At3dLicense;
  createdAt: IsoDatetime;
  updatedAt: IsoDatetime;
};

// ---------------------------------------------------------------------------
// app.at3d.model
// ---------------------------------------------------------------------------

export type At3dVec3Object = {
  x: number;
  y: number;
  z: number;
};

export type At3dModelFormat = 'gltf' | 'vrm' | 'splat' | 'external';

export type At3dGltfData = {
  $type?: 'app.at3d.model#gltfData';
  model: AtProtoBlobRef;
  animations?: AtProtoBlobRef;
  textures?: AtProtoBlobRef[];
};

export type At3dVrmData = {
  $type?: 'app.at3d.model#vrmData';
  model: AtProtoBlobRef;
  vrmVersion?: '0.x' | '1.0' | (string & {});
};

export type At3dSplatData = {
  $type?: 'app.at3d.model#splatData';
  model: AtProtoBlobRef;
  splatFormat?: 'ply' | 'splat' | 'spz' | 'ksplat' | (string & {});
  gaussianCount?: number;
};

export type At3dExternalData = {
  $type?: 'app.at3d.model#externalData';
  uri: string;
  mimeType?: string;
  sha256?: string;
  fileSize?: number;
};

export type At3dModelData =
  | At3dGltfData
  | At3dVrmData
  | At3dSplatData
  | At3dExternalData;

export type At3dSkeletonType = 'mixamo' | 'vrm' | 'humanoid-generic' | 'custom' | (string & {});

export type At3dModelMetadata = {
  polyCount?: number;
  triangleCount?: number;
  vertexCount?: number;
  boundingBox?: At3dVec3Object;
  materialCount?: number;
  hasAnimations?: boolean;
  hasSkeleton?: boolean;
  skeletonType?: At3dSkeletonType;
  gaussianCount?: number;
};

export type At3dModelRecord = {
  $type?: 'app.at3d.model';
  name: string;
  description?: string;
  format: At3dModelFormat | (string & {});
  data: At3dModelData;
  metadata?: At3dModelMetadata;
  license?: At3dLicense;
  tags?: string[];
  thumbnail?: AtProtoBlobRef;
  createdAt: IsoDatetime;
  updatedAt: IsoDatetime;
};

// ---------------------------------------------------------------------------
// app.at3d.avatar
// ---------------------------------------------------------------------------

export type At3dAvatarFormat = 'parametric' | 'gltf' | 'vrm';

export type At3dParametricAppearance = {
  $type?: 'app.at3d.avatar#parametricAppearance';
  system: string;
  skinColor?: number;
  hairColor?: number;
  hairStyle?: number;
  outfitColor?: number;
  pantsColor?: number;
  bottomType?: number;
  hatType?: number;
  accessoryColor?: number;
  eyeType?: number;
  mouthType?: number;
  noseType?: number;
  backType?: number;
  bodyHeight?: number;
  bodyWidth?: number;
  extraParams?: string;
};

export type At3dGltfAppearance = {
  $type?: 'app.at3d.avatar#gltfAppearance';
  model: AtProtoBlobRef;
  animations?: AtProtoBlobRef;
  skeleton?: At3dSkeletonType;
  boundingBox?: At3dVec3Object;
};

export type At3dVrmAppearance = {
  $type?: 'app.at3d.avatar#vrmAppearance';
  model: AtProtoBlobRef;
  vrmVersion?: '0.x' | '1.0' | (string & {});
};

export type At3dAvatarAppearance =
  | At3dParametricAppearance
  | At3dGltfAppearance
  | At3dVrmAppearance;

export type At3dLodVariant = {
  quality: 'low' | 'medium' | 'high' | (string & {});
  model: AtProtoBlobRef;
  triangleCount?: number;
};

export type At3dAvatarRecord = {
  $type?: 'app.at3d.avatar';
  name?: string;
  format: At3dAvatarFormat | (string & {});
  appearance: At3dAvatarAppearance;
  lod?: At3dLodVariant[];
  thumbnail?: AtProtoBlobRef;
  createdAt: IsoDatetime;
  updatedAt: IsoDatetime;
};

// ---------------------------------------------------------------------------
// Normalized renderer-facing IR (pure JS numbers, resolved units & defaults)
// ---------------------------------------------------------------------------

export type NormalizedTransform = {
  position: Vec3;
  /** Original Euler rotation in radians (at3d convention) */
  rotationRad: Vec3;
  /** Euler rotation in degrees (`use.gpu` `composeTransform` / `gl-matrix` `quat.fromEuler` convention) */
  rotationDeg: Vec3;
  scale: Vec3;
};

export type NormalizedMaterial = {
  color: string;
  roughness: number;
  metalness: number;
  opacity: number;
};

export type NormalizedModelEntity = {
  kind: 'model';
  id: string;
  name?: string;
  modelRef: AtUri;
  transform: NormalizedTransform;
  visible: boolean;
  physics: At3dObjectPhysics;
};

export type NormalizedPrimitiveEntity = {
  kind: 'primitive';
  id: string;
  name?: string;
  shape: At3dPrimitiveShape;
  material: NormalizedMaterial;
  transform: NormalizedTransform;
  visible: boolean;
  physics: At3dObjectPhysics;
};

export type NormalizedSceneEntity = NormalizedModelEntity | NormalizedPrimitiveEntity;

export type NormalizedLightEntity = {
  kind: 'light';
  id: string;
  lightType: At3dLightType;
  color: string;
  intensity: number;
  transform: NormalizedTransform;
  castShadow: boolean;
  range: number;
  /** Spot cone angle in radians */
  angle: number;
};

export type CompatibilitySeverity = 'info' | 'warning' | 'error';

export type CompatibilityIssue = {
  severity: CompatibilitySeverity;
  code: string;
  path: string;
  message: string;
};

export type NormalizedScene = {
  name: string;
  description?: string;
  entities: NormalizedSceneEntity[];
  lights: NormalizedLightEntity[];
  skybox?: At3dSkyboxConfig;
  spawnPoint: NormalizedTransform;
  bounds?: { min: Vec3; max: Vec3 };
  physics?: { gravity: Vec3; collisionEnabled: boolean };
  audioCount: number;
  portalCount: number;
  tags: string[];
  license?: At3dLicense;
  issues: CompatibilityIssue[];
};

// ---------------------------------------------------------------------------
// Interchange Bundle (portable in-memory container for export / import)
// ---------------------------------------------------------------------------

export type At3dBundle = {
  sceneUri: AtUri;
  scene: At3dSceneRecord;
  /** Referenced `app.at3d.model` records keyed by AT URI */
  models: Record<AtUri, At3dModelRecord>;
  /** Binary blob bytes (e.g. `.glb` files) keyed by blob `ref.$link` CID/key */
  blobs: Record<string, Uint8Array>;
};
