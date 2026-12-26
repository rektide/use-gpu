/**
 * Constrained, reversible animation bridge between canonical Use.GPU `<Animate>`
 * (`@use-gpu/frame`) and glTF 2.0 `animations[]` + `KHR_animation_pointer`.
 *
 * See `doc/at3d-animations.md` for the full specification of supported targets,
 * interpolation semantics, quaternion shortest-arc rules, and intentional
 * constraints.
 */

import {
  Accessor,
  Animation,
  AnimationSampler,
  Document,
  Extension,
  ExtensionProperty,
  PropertyType,
  VertexLayout,
  WebIO,
} from "@gltf-transform/core";
import type {
  Buffer as GltfBuffer,
  GLTF,
  IProperty,
  Material,
  Node as GltfNode,
  Nullable,
  ReaderContext,
  Transform,
  WriterContext,
} from "@gltf-transform/core";
import { dedup, prune, weld } from "@gltf-transform/functions";
import type { Keyframe } from "@use-gpu/frame";

import { buildGlb } from "./glb";
import type {
  BuildGlbOptions,
  BuiltGlbResult,
  CapturedMeshSource,
  GlbOptimizeOptions,
} from "./glb";
import type { Vec3 } from "./types";

// ---------------------------------------------------------------------------
// Constants & Constrained Reversible IR
// ---------------------------------------------------------------------------

/** Official Khronos glTF 2.0 extension name for JSON Pointer animation targets. */
export const KHR_ANIMATION_POINTER = "KHR_animation_pointer" as const;

/** Numeric 4-tuple (`[x, y, z, w]` quaternion or `[r, g, b, a]` linear color). */
export type Vec4 = [number, number, number, number];

/**
 * Interpolation modes supported by the reversible Use.GPU `<Animate>` ↔ glTF 2.0 subset:
 * - `'linear'` ↔ glTF `LINEAR` (exact 1:1, SLERP for `quaternion`)
 * - `'hold'`   ↔ glTF `STEP`   (exact 1:1)
 * - `'cosine'` ↔ glTF `CUBICSPLINE` with zero in/out tangents + `extras.usegpu.ease = 'cosine'`
 */
export type ReversibleEase = "linear" | "hold" | "cosine";

/** Single keyframe sample in the constrained reversible IR. */
export type ReversibleKeyframe<T> = {
  /** Timestamp in seconds (`>= 0`, strictly monotonic within a track). */
  time: number;
  value: T;
};

export type NodeAnimationProp = "position" | "quaternion" | "scale";

export type NodeAnimationTrack =
  | {
      targetNodeName: string;
      prop: "position";
      ease: ReversibleEase;
      keyframes: ReversibleKeyframe<Vec3>[];
    }
  | {
      targetNodeName: string;
      prop: "quaternion";
      ease: ReversibleEase;
      keyframes: ReversibleKeyframe<Vec4>[];
    }
  | {
      targetNodeName: string;
      prop: "scale";
      ease: ReversibleEase;
      keyframes: ReversibleKeyframe<Vec3>[];
    };

export type MaterialAnimationProp = "albedo" | "roughness" | "metalness" | "emissive";

export type MaterialAnimationTrack =
  | {
      targetMaterialName: string;
      prop: "albedo";
      ease: ReversibleEase;
      keyframes: ReversibleKeyframe<Vec4>[];
    }
  | {
      targetMaterialName: string;
      prop: "roughness";
      ease: ReversibleEase;
      keyframes: ReversibleKeyframe<number>[];
    }
  | {
      targetMaterialName: string;
      prop: "metalness";
      ease: ReversibleEase;
      keyframes: ReversibleKeyframe<number>[];
    }
  | {
      targetMaterialName: string;
      prop: "emissive";
      ease: ReversibleEase;
      keyframes: ReversibleKeyframe<Vec3>[];
    };

export type ReversibleAnimationClip = {
  name: string;
  loop?: boolean;
  mirror?: boolean;
  nodeTracks: NodeAnimationTrack[];
  materialTracks: MaterialAnimationTrack[];
};

// ---------------------------------------------------------------------------
// Lowered Use.GPU `<Animate>` Prop Shapes
// ---------------------------------------------------------------------------

export type UseGpuNodeTrackMap = Partial<{
  position: Keyframe<Vec3>[];
  quaternion: Keyframe<Vec4>[];
  scale: Keyframe<Vec3>[];
}>;

export type UseGpuNodeTrackTypes = Partial<{
  position: "number";
  quaternion: "quat";
  scale: "number";
}>;

export type UseGpuAnimateNodeProps = {
  tracks: UseGpuNodeTrackMap;
  types: UseGpuNodeTrackTypes;
  ease: ReversibleEase;
  loop?: boolean;
  mirror?: boolean;
  duration: number;
};

export type UseGpuMaterialTrackMap = Partial<{
  albedo: Keyframe<Vec4>[];
  roughness: Keyframe<number>[];
  metalness: Keyframe<number>[];
  emissive: Keyframe<Vec3>[];
}>;

export type UseGpuMaterialTrackTypes = Partial<{
  albedo: "number";
  roughness: "number";
  metalness: "number";
  emissive: "number";
}>;

export type UseGpuAnimateMaterialProps = {
  tracks: UseGpuMaterialTrackMap;
  types: UseGpuMaterialTrackTypes;
  ease: ReversibleEase;
  loop?: boolean;
  mirror?: boolean;
  duration: number;
};

export type LoweredClipAnimateProps = {
  name: string;
  duration: number;
  nodes: Record<string, UseGpuAnimateNodeProps>;
  materials: Record<string, UseGpuAnimateMaterialProps>;
};

export type DecodedAnimatedGlb = {
  document: Document;
  clips: ReversibleAnimationClip[];
};

// ---------------------------------------------------------------------------
// Mapping Tables
// ---------------------------------------------------------------------------

const NODE_PROP_TO_GLTF_PATH: Record<NodeAnimationProp, GLTF.AnimationChannelTargetPath> = {
  position: "translation",
  quaternion: "rotation",
  scale: "scale",
};

const GLTF_PATH_TO_NODE_PROP: Partial<Record<string, NodeAnimationProp>> = {
  translation: "position",
  rotation: "quaternion",
  scale: "scale",
};

const MATERIAL_PROP_TO_POINTER_SUFFIX: Record<MaterialAnimationProp, string> = {
  albedo: "pbrMetallicRoughness/baseColorFactor",
  roughness: "pbrMetallicRoughness/roughnessFactor",
  metalness: "pbrMetallicRoughness/metallicFactor",
  emissive: "emissiveFactor",
};

const POINTER_SUFFIX_TO_MATERIAL_PROP: Record<string, MaterialAnimationProp> = {
  "pbrMetallicRoughness/baseColorFactor": "albedo",
  "pbrMetallicRoughness/roughnessFactor": "roughness",
  "pbrMetallicRoughness/metallicFactor": "metalness",
  emissiveFactor: "emissive",
};

const MATERIAL_POINTER_RE = /^\/materials\/(\d+)\/(.+)$/;

const VALID_EASES = new Set<ReversibleEase>(["linear", "hold", "cosine"]);

const ZERO_TANGENT_EPS = 1e-6;

// ---------------------------------------------------------------------------
// Custom `@gltf-transform/core` Extension: `KHR_animation_pointer`
// ---------------------------------------------------------------------------

interface IAnimationPointer extends IProperty {
  pointer: string;
  materialPath: string;
  targetMaterial: Material;
}

/**
 * `@gltf-transform/core` `ExtensionProperty` attached to an `AnimationChannel`
 * to store a `KHR_animation_pointer` JSON Pointer target.
 *
 * When targeting a `Material` property (`/materials/{i}/...`), a live graph
 * reference to the `Material` is stored alongside the relative property path
 * (`materialPath`), so material index remapping on write is automatic.
 */
export class AnimationPointer extends ExtensionProperty<IAnimationPointer> {
  public static readonly EXTENSION_NAME = KHR_ANIMATION_POINTER;
  public readonly extensionName = KHR_ANIMATION_POINTER;
  public readonly propertyType = "AnimationPointer";
  public readonly parentTypes = [PropertyType.ANIMATION_CHANNEL];

  protected init(): void {
    // Initialization handled by propertyType/extensionName fields.
  }

  protected getDefaults(): Nullable<IAnimationPointer> {
    return Object.assign(super.getDefaults(), {
      pointer: "",
      materialPath: "",
      targetMaterial: null,
    });
  }

  public getPointer(): string {
    return this.get("pointer");
  }

  public setPointer(pointer: string): this {
    return this.set("pointer", pointer);
  }

  public getMaterialPath(): string {
    return this.get("materialPath");
  }

  public setMaterialPath(materialPath: string): this {
    return this.set("materialPath", materialPath);
  }

  public getTargetMaterial(): Material | null {
    return this.getRef("targetMaterial");
  }

  public setTargetMaterial(material: Material | null): this {
    return this.setRef("targetMaterial", material);
  }
}

/**
 * Lightweight `@gltf-transform/core` `Extension` implementing read/write
 * serialization of Khronos `KHR_animation_pointer` on `AnimationChannel.target`.
 *
 * Register this extension on `WebIO` / `NodeIO` via
 * `io.registerExtensions([KHRAnimationPointer])` when reading `.glb` assets
 * containing material/light animations (or use `createAnimatedGlbIO()` /
 * `decodeAnimatedGlb()`).
 */
export class KHRAnimationPointer extends Extension {
  public static readonly EXTENSION_NAME = KHR_ANIMATION_POINTER;
  public readonly extensionName = KHR_ANIMATION_POINTER;

  public createPointer(name = ""): AnimationPointer {
    return new AnimationPointer(this.document.getGraph(), name);
  }

  public read(context: ReaderContext): this {
    const animationDefs = context.jsonDoc.json.animations ?? [];
    for (let animIdx = 0; animIdx < animationDefs.length; animIdx++) {
      const animationDef = animationDefs[animIdx];
      const animation = context.animations[animIdx];
      if (!animation) continue;

      const channelDefs = animationDef.channels ?? [];
      const channels = animation.listChannels();
      for (let chanIdx = 0; chanIdx < channelDefs.length; chanIdx++) {
        const channelDef = channelDefs[chanIdx];
        const channel = channels[chanIdx];
        if (!channel || !channelDef.target) continue;

        const targetPath = channelDef.target.path as string;
        const extDef = channelDef.target.extensions?.[KHR_ANIMATION_POINTER] as
          | { pointer?: unknown }
          | undefined;
        if (targetPath !== "pointer" || !extDef || typeof extDef.pointer !== "string") {
          continue;
        }

        const ptr = this.createPointer().setPointer(extDef.pointer);
        const matMatch = MATERIAL_POINTER_RE.exec(extDef.pointer);
        if (matMatch) {
          const matIndex = Number(matMatch[1]);
          const matPath = matMatch[2];
          const material = context.materials[matIndex];
          if (material) {
            ptr.setTargetMaterial(material).setMaterialPath(matPath);
          }
        }
        channel.setExtension(KHR_ANIMATION_POINTER, ptr);
      }
    }
    return this;
  }

  public write(context: WriterContext): this {
    const jsonAnimations = context.jsonDoc.json.animations;
    if (!jsonAnimations) return this;

    for (const animation of this.document.getRoot().listAnimations()) {
      const animIdx = context.animationIndexMap.get(animation);
      if (animIdx === undefined) continue;
      const animationDef = jsonAnimations[animIdx];
      if (!animationDef) continue;

      const channels = animation.listChannels();
      for (let chanIdx = 0; chanIdx < channels.length; chanIdx++) {
        const channel = channels[chanIdx];
        const ptr = channel.getExtension<AnimationPointer>(KHR_ANIMATION_POINTER);
        if (!ptr) continue;

        const channelDef = animationDef.channels[chanIdx];
        if (!channelDef) continue;

        let pointer = ptr.getPointer();
        const targetMat = ptr.getTargetMaterial();
        const matPath = ptr.getMaterialPath();
        if (targetMat && matPath) {
          const matIdx = context.materialIndexMap.get(targetMat);
          if (matIdx === undefined) {
            throw new Error(
              `KHR_animation_pointer target material "${targetMat.getName()}" is not attached to the Document root`,
            );
          }
          pointer = `/materials/${matIdx}/${matPath}`;
        }

        if (!pointer) {
          throw new Error("KHR_animation_pointer channel is missing a JSON pointer string");
        }

        delete channelDef.target.node;
        channelDef.target.path = "pointer" as GLTF.AnimationChannelTargetPath;
        channelDef.target.extensions = {
          ...channelDef.target.extensions,
          [KHR_ANIMATION_POINTER]: { pointer },
        };
      }
    }
    return this;
  }
}

/**
 * Create a `WebIO` instance configured with `KHRAnimationPointer` and the
 * requested vertex buffer layout (defaults to `'separate'` for `@use-gpu/gltf`
 * compatibility).
 */
export function createAnimatedGlbIO(vertexLayout: "separate" | "interleaved" = "separate"): WebIO {
  return new WebIO()
    .registerExtensions([KHRAnimationPointer])
    .setVertexLayout(
      vertexLayout === "interleaved" ? VertexLayout.INTERLEAVED : VertexLayout.SEPARATE,
    );
}

// ---------------------------------------------------------------------------
// Quaternion & Mirroring Helpers
// ---------------------------------------------------------------------------

function normalizeQuat(q: Vec4): Vec4 {
  const lenSq = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
  if (!Number.isFinite(lenSq) || lenSq <= 0) {
    throw new RangeError(
      `Quaternion keyframe must have positive finite length, got [${q.join(", ")}]`,
    );
  }
  const inv = 1 / Math.sqrt(lenSq);
  return [q[0] * inv, q[1] * inv, q[2] * inv, q[3] * inv];
}

/**
 * Generate shortest-arc-safe unit quaternion keyframes for a smooth axis spin.
 *
 * Because both glTF 2.0 SLERP and Use.GPU `EaseQuat` (`quat.slerp`) take the
 * shortest arc between adjacent keyframes, a full 360° rotation MUST be
 * subdivided into `stepsPerTurn >= 3` steps (default `4` = 90° per step) so
 * every adjacent step is `<= 120°` and consecutive quaternions maintain a
 * positive dot product (`dot(q[i], q[i+1]) > 0`).
 *
 * @param axis Rotation axis (normalized internally; must be non-zero).
 * @param durationSec Total spin duration in seconds (`> 0`).
 * @param turns Number of full 360° turns (default `1`; negative reverses direction).
 * @param stepsPerTurn Subdivisions per full turn (default `4`, minimum `3`).
 */
export function makeAxisSpinKeyframes(
  axis: Vec3,
  durationSec: number,
  turns = 1,
  stepsPerTurn = 4,
): ReversibleKeyframe<Vec4>[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new RangeError(`durationSec must be a positive finite number, got ${durationSec}`);
  }
  if (!Number.isFinite(turns) || turns === 0) {
    throw new RangeError(`turns must be a non-zero finite number, got ${turns}`);
  }
  if (!Number.isInteger(stepsPerTurn) || stepsPerTurn < 3) {
    throw new RangeError(
      `stepsPerTurn must be an integer >= 3 (<= 120° per step) for shortest-arc SLERP, got ${stepsPerTurn}`,
    );
  }

  const axisLenSq = axis[0] * axis[0] + axis[1] * axis[1] + axis[2] * axis[2];
  if (!Number.isFinite(axisLenSq) || axisLenSq <= 0) {
    throw new RangeError(`axis must be a non-zero finite vector, got [${axis.join(", ")}]`);
  }
  const invLen = 1 / Math.sqrt(axisLenSq);
  const ax = axis[0] * invLen;
  const ay = axis[1] * invLen;
  const az = axis[2] * invLen;

  const totalSteps = Math.max(1, Math.ceil(Math.abs(turns) * stepsPerTurn));
  const totalAngle = turns * 2 * Math.PI;
  const keyframes: ReversibleKeyframe<Vec4>[] = [];

  for (let i = 0; i <= totalSteps; i++) {
    const u = i / totalSteps;
    const halfAngle = (u * totalAngle) / 2;
    const s = Math.sin(halfAngle);
    const c = Math.cos(halfAngle);
    // Avoid -0 for clean exact comparisons and JSON dumps.
    const clean = (n: number) => (Object.is(n, -0) ? 0 : n);
    keyframes.push({
      time: clean(u * durationSec),
      value: [clean(ax * s), clean(ay * s), clean(az * s), clean(c)],
    });
  }

  return keyframes;
}

/**
 * Unroll a `mirror: true` clip into an explicit forward-then-reverse keyframe
 * sequence (`[0..T] -> [0..2T]`) with `mirror: false`, useful when exporting
 * ping-pong motion for third-party glTF viewers that ignore `extras.usegpu`.
 */
export function unrollMirroredClip(clip: ReversibleAnimationClip): ReversibleAnimationClip {
  validateAnimationClip(clip);
  if (!clip.mirror) {
    return {
      ...clip,
      nodeTracks: clip.nodeTracks.map((t) => ({
        ...t,
        keyframes: t.keyframes.map(cloneKeyframe),
      })) as NodeAnimationTrack[],
      materialTracks: clip.materialTracks.map((t) => ({
        ...t,
        keyframes: t.keyframes.map(cloneKeyframe),
      })) as MaterialAnimationTrack[],
    };
  }

  const duration = getClipDuration(clip);
  const unrollKeyframes = <T extends number | Vec3 | Vec4>(
    kfs: ReversibleKeyframe<T>[],
  ): ReversibleKeyframe<T>[] => {
    if (kfs.length <= 1) return kfs.map(cloneKeyframe);
    const out = kfs.map(cloneKeyframe);
    const lastTime = kfs[kfs.length - 1].time;
    const startIdx = lastTime === duration ? kfs.length - 2 : kfs.length - 1;
    for (let i = startIdx; i >= 0; i--) {
      const mirroredTime = duration + (duration - kfs[i].time);
      out.push({
        time: mirroredTime,
        value: cloneValue(kfs[i].value),
      });
    }
    return out;
  };

  return {
    name: clip.name,
    loop: clip.loop,
    mirror: false,
    nodeTracks: clip.nodeTracks.map((track) => ({
      ...track,
      keyframes: unrollKeyframes(track.keyframes as ReversibleKeyframe<Vec3 | Vec4>[]),
    })) as NodeAnimationTrack[],
    materialTracks: clip.materialTracks.map((track) => ({
      ...track,
      keyframes: unrollKeyframes(track.keyframes as ReversibleKeyframe<number | Vec3 | Vec4>[]),
    })) as MaterialAnimationTrack[],
  };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function assertFiniteTuple(value: unknown, expectedLen: number, label: string): void {
  if (!Array.isArray(value) || value.length !== expectedLen) {
    throw new RangeError(`${label} must be a length-${expectedLen} numeric tuple`);
  }
  for (let i = 0; i < expectedLen; i++) {
    if (typeof value[i] !== "number" || !Number.isFinite(value[i])) {
      throw new RangeError(`${label}[${i}] must be a finite number, got ${String(value[i])}`);
    }
  }
}

function validateKeyframes(
  keyframes: ReversibleKeyframe<unknown>[],
  ease: ReversibleEase,
  label: string,
  valueKind: "scalar" | "vec3" | "vec4" | "quat",
): void {
  if (!VALID_EASES.has(ease)) {
    throw new RangeError(`${label}: unsupported ease "${String(ease)}"`);
  }
  if (!Array.isArray(keyframes) || keyframes.length === 0) {
    throw new RangeError(`${label}: keyframes must be a non-empty array`);
  }

  let prevTime = -Infinity;
  for (let i = 0; i < keyframes.length; i++) {
    const kf = keyframes[i];
    if (typeof kf.time !== "number" || !Number.isFinite(kf.time)) {
      throw new RangeError(`${label}[${i}].time must be a finite number, got ${String(kf.time)}`);
    }
    if (kf.time < 0) {
      throw new RangeError(`${label}[${i}].time must be non-negative, got ${kf.time}`);
    }
    if (i > 0 && kf.time <= prevTime) {
      throw new RangeError(
        `${label}[${i}].time (${kf.time}) must be strictly greater than previous keyframe time (${prevTime})`,
      );
    }
    prevTime = kf.time;

    if (valueKind === "scalar") {
      if (typeof kf.value !== "number" || !Number.isFinite(kf.value)) {
        throw new RangeError(`${label}[${i}].value must be a finite number`);
      }
    } else if (valueKind === "vec3") {
      assertFiniteTuple(kf.value, 3, `${label}[${i}].value`);
    } else if (valueKind === "vec4") {
      assertFiniteTuple(kf.value, 4, `${label}[${i}].value`);
    } else {
      assertFiniteTuple(kf.value, 4, `${label}[${i}].value`);
      normalizeQuat(kf.value as Vec4);
    }
  }
}

/**
 * Validate a `ReversibleAnimationClip` against all invariants of the
 * constrained reversible subset (non-empty strictly monotonic non-negative
 * timestamps, valid tuple arities, non-zero quaternions, unique channels).
 */
export function validateAnimationClip(clip: ReversibleAnimationClip): void {
  const seenNodeChannels = new Set<string>();
  for (const track of clip.nodeTracks) {
    if (!track.targetNodeName) {
      throw new RangeError(
        `Animation clip "${clip.name}": nodeTrack targetNodeName must be non-empty`,
      );
    }
    const channelKey = `${track.targetNodeName}::${track.prop}`;
    if (seenNodeChannels.has(channelKey)) {
      throw new RangeError(
        `Animation clip "${clip.name}": duplicate node track for "${track.targetNodeName}.${track.prop}"`,
      );
    }
    seenNodeChannels.add(channelKey);

    const kind = track.prop === "quaternion" ? "quat" : "vec3";
    validateKeyframes(
      track.keyframes,
      track.ease,
      `clip "${clip.name}" node "${track.targetNodeName}.${track.prop}"`,
      kind,
    );
  }

  const seenMatChannels = new Set<string>();
  for (const track of clip.materialTracks) {
    if (!track.targetMaterialName) {
      throw new RangeError(
        `Animation clip "${clip.name}": materialTrack targetMaterialName must be non-empty`,
      );
    }
    const channelKey = `${track.targetMaterialName}::${track.prop}`;
    if (seenMatChannels.has(channelKey)) {
      throw new RangeError(
        `Animation clip "${clip.name}": duplicate material track for "${track.targetMaterialName}.${track.prop}"`,
      );
    }
    seenMatChannels.add(channelKey);

    const kind = track.prop === "albedo" ? "vec4" : track.prop === "emissive" ? "vec3" : "scalar";
    validateKeyframes(
      track.keyframes,
      track.ease,
      `clip "${clip.name}" material "${track.targetMaterialName}.${track.prop}"`,
      kind,
    );
  }
}

// ---------------------------------------------------------------------------
// Internal Sampler Pack / Unpack
// ---------------------------------------------------------------------------

function packSampler(
  doc: Document,
  buffer: GltfBuffer,
  ease: ReversibleEase,
  times: number[],
  flatValues: number[],
  accessorType: GLTF.AccessorType,
  componentCount: number,
): AnimationSampler {
  const input = doc
    .createAccessor()
    .setType(Accessor.Type.SCALAR)
    .setArray(new Float32Array(times))
    .setBuffer(buffer);

  const count = times.length;
  let outputArray: Float32Array<ArrayBuffer>;
  let interpolation: GLTF.AnimationSamplerInterpolation;

  if (ease === "cosine") {
    // glTF 2.0 CUBICSPLINE layout: [inTangent, value, outTangent] per keyframe.
    // Zero in/out tangents produce Hermite smoothstep (3u^2 - 2u^3) in external
    // viewers while `extras.usegpu.ease = 'cosine'` preserves exact round-trip.
    outputArray = new Float32Array(count * 3 * componentCount);
    for (let i = 0; i < count; i++) {
      const srcOffset = i * componentCount;
      const dstValueOffset = (i * 3 + 1) * componentCount;
      for (let c = 0; c < componentCount; c++) {
        outputArray[dstValueOffset + c] = flatValues[srcOffset + c];
      }
    }
    interpolation = AnimationSampler.Interpolation.CUBICSPLINE;
  } else {
    outputArray = new Float32Array(flatValues);
    interpolation =
      ease === "hold" ? AnimationSampler.Interpolation.STEP : AnimationSampler.Interpolation.LINEAR;
  }

  const output = doc.createAccessor().setType(accessorType).setArray(outputArray).setBuffer(buffer);

  const sampler = doc
    .createAnimationSampler()
    .setInput(input)
    .setOutput(output)
    .setInterpolation(interpolation);

  if (ease === "cosine") {
    sampler.setExtras({ usegpu: { ease: "cosine" } });
  }

  return sampler;
}

function unpackSampler(
  sampler: AnimationSampler,
  expectedComponents: number,
  label: string,
): { ease: ReversibleEase; times: number[]; values: number[][] } {
  const input = sampler.getInput();
  const output = sampler.getOutput();
  if (!input || !output) {
    throw new Error(`${label}: animation sampler is missing input or output accessor`);
  }

  const inputArray = input.getArray();
  const outputArray = output.getArray();
  if (!inputArray || !outputArray) {
    throw new Error(`${label}: animation sampler accessor has no data`);
  }

  const count = input.getCount();
  if (count === 0) {
    throw new RangeError(`${label}: animation sampler has 0 keyframes`);
  }

  const elemSize = output.getElementSize();
  if (elemSize !== expectedComponents) {
    throw new RangeError(
      `${label}: expected ${expectedComponents}-component output accessor, got ${output.getType()} (${elemSize})`,
    );
  }

  const times: number[] = [];
  for (let i = 0; i < count; i++) {
    times.push(input.getScalar(i));
  }

  const interpolation = sampler.getInterpolation();
  const extras = sampler.getExtras() as { usegpu?: { ease?: unknown } } | undefined;
  const values: number[][] = [];

  if (interpolation === "LINEAR" || interpolation === "STEP") {
    if (output.getCount() !== count) {
      throw new RangeError(
        `${label}: output count (${output.getCount()}) does not match input count (${count})`,
      );
    }
    for (let i = 0; i < count; i++) {
      const elem: number[] = [];
      output.getElement(i, elem);
      values.push(elem);
    }
    return {
      ease: interpolation === "STEP" ? "hold" : "linear",
      times,
      values,
    };
  }

  if (interpolation === "CUBICSPLINE") {
    if (output.getCount() !== count * 3) {
      throw new RangeError(
        `${label}: CUBICSPLINE output count (${output.getCount()}) must equal 3 * input count (${count * 3})`,
      );
    }

    const taggedCosine = extras?.usegpu?.ease === "cosine";
    if (!taggedCosine) {
      // Only zero-tangent Hermite splines belong to the reversible cosine subset;
      // arbitrary non-zero tangents cannot round-trip without baking.
      const tmp: number[] = [];
      for (let i = 0; i < count; i++) {
        output.getElement(i * 3, tmp);
        if (tmp.some((v) => Math.abs(v) > ZERO_TANGENT_EPS)) {
          throw new Error(
            `${label}: non-zero CUBICSPLINE in-tangents are outside the reversible subset (bake to LINEAR keyframes)`,
          );
        }
        output.getElement(i * 3 + 2, tmp);
        if (tmp.some((v) => Math.abs(v) > ZERO_TANGENT_EPS)) {
          throw new Error(
            `${label}: non-zero CUBICSPLINE out-tangents are outside the reversible subset (bake to LINEAR keyframes)`,
          );
        }
      }
    }

    for (let i = 0; i < count; i++) {
      const elem: number[] = [];
      output.getElement(i * 3 + 1, elem);
      values.push(elem);
    }
    return { ease: "cosine", times, values };
  }

  throw new Error(`${label}: unsupported glTF interpolation "${String(interpolation)}"`);
}

// ---------------------------------------------------------------------------
// Document Encode (`attachClipToDocument`) & Decode (`decodeDocumentAnimations`)
// ---------------------------------------------------------------------------

function findUniqueNodeByName(doc: Document, name: string): GltfNode {
  const matches = doc
    .getRoot()
    .listNodes()
    .filter((node) => node.getName() === name);
  if (matches.length === 0) {
    throw new Error(`Unknown animation target node "${name}" in glTF Document`);
  }
  if (matches.length > 1) {
    throw new Error(
      `Ambiguous animation target node "${name}": ${matches.length} nodes share that name`,
    );
  }
  return matches[0];
}

function findUniqueMaterialByName(doc: Document, name: string): Material {
  const matches = doc
    .getRoot()
    .listMaterials()
    .filter((mat) => mat.getName() === name);
  if (matches.length === 0) {
    throw new Error(`Unknown animation target material "${name}" in glTF Document`);
  }
  if (matches.length > 1) {
    throw new Error(
      `Ambiguous animation target material "${name}": ${matches.length} materials share that name`,
    );
  }
  return matches[0];
}

/**
 * Attach a `ReversibleAnimationClip` to a `@gltf-transform/core` `Document`.
 *
 * Writes standard glTF 2.0 core TRS channels (`translation`, `rotation`, `scale`)
 * for `nodeTracks` and Khronos `KHR_animation_pointer` extension channels for
 * `materialTracks`.
 *
 * Note: If you run `@gltf-transform/functions`'s `prune()`, run it BEFORE
 * calling `attachClipToDocument` (or exclude `PropertyType.ANIMATION`) because
 * `prune()` disposes `AnimationChannel`s without a `targetNode`.
 */
export function attachClipToDocument(doc: Document, clip: ReversibleAnimationClip): Animation {
  validateAnimationClip(clip);

  // Resolve all targets up front so we fail cleanly without leaving partial state.
  const resolvedNodes = clip.nodeTracks.map((track) => ({
    track,
    node: findUniqueNodeByName(doc, track.targetNodeName),
  }));
  const resolvedMaterials = clip.materialTracks.map((track) => ({
    track,
    material: findUniqueMaterialByName(doc, track.targetMaterialName),
  }));

  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const animation = doc.createAnimation(clip.name);

  if (clip.loop !== undefined || clip.mirror !== undefined) {
    const usegpuExtras: Record<string, unknown> = {};
    if (clip.loop !== undefined) usegpuExtras.loop = clip.loop;
    if (clip.mirror !== undefined) usegpuExtras.mirror = clip.mirror;
    animation.setExtras({ usegpu: usegpuExtras });
  }

  for (const { track, node } of resolvedNodes) {
    const times = track.keyframes.map((kf) => kf.time);
    const flatValues: number[] = [];
    let accessorType: GLTF.AccessorType;
    let componentCount: number;

    if (track.prop === "quaternion") {
      accessorType = Accessor.Type.VEC4;
      componentCount = 4;
      for (const kf of track.keyframes) {
        const q = normalizeQuat(kf.value);
        flatValues.push(q[0], q[1], q[2], q[3]);
      }
    } else {
      accessorType = Accessor.Type.VEC3;
      componentCount = 3;
      for (const kf of track.keyframes) {
        flatValues.push(kf.value[0], kf.value[1], kf.value[2]);
      }
    }

    const sampler = packSampler(
      doc,
      buffer,
      track.ease,
      times,
      flatValues,
      accessorType,
      componentCount,
    );
    const channel = doc
      .createAnimationChannel()
      .setTargetNode(node)
      .setTargetPath(NODE_PROP_TO_GLTF_PATH[track.prop])
      .setSampler(sampler);

    animation.addSampler(sampler);
    animation.addChannel(channel);
  }

  if (resolvedMaterials.length > 0) {
    const pointerExt = doc.createExtension(KHRAnimationPointer).setRequired(false);

    for (const { track, material } of resolvedMaterials) {
      const times = track.keyframes.map((kf) => kf.time);
      const flatValues: number[] = [];
      let accessorType: GLTF.AccessorType;
      let componentCount: number;

      if (track.prop === "albedo") {
        accessorType = Accessor.Type.VEC4;
        componentCount = 4;
        for (const kf of track.keyframes) {
          flatValues.push(kf.value[0], kf.value[1], kf.value[2], kf.value[3]);
        }
      } else if (track.prop === "emissive") {
        accessorType = Accessor.Type.VEC3;
        componentCount = 3;
        for (const kf of track.keyframes) {
          flatValues.push(kf.value[0], kf.value[1], kf.value[2]);
        }
      } else {
        accessorType = Accessor.Type.SCALAR;
        componentCount = 1;
        for (const kf of track.keyframes) {
          flatValues.push(kf.value);
        }
      }

      const sampler = packSampler(
        doc,
        buffer,
        track.ease,
        times,
        flatValues,
        accessorType,
        componentCount,
      );
      const matSuffix = MATERIAL_PROP_TO_POINTER_SUFFIX[track.prop];
      const matIndex = doc.getRoot().listMaterials().indexOf(material);
      const pointerProp = pointerExt
        .createPointer()
        .setTargetMaterial(material)
        .setMaterialPath(matSuffix)
        .setPointer(`/materials/${matIndex}/${matSuffix}`);

      const channel = doc
        .createAnimationChannel()
        .setTargetPath("pointer" as GLTF.AnimationChannelTargetPath)
        .setSampler(sampler)
        .setExtension(KHR_ANIMATION_POINTER, pointerProp);

      animation.addSampler(sampler);
      animation.addChannel(channel);
    }
  }

  return animation;
}

/**
 * Decode all animations in a `@gltf-transform/core` `Document` back into
 * `ReversibleAnimationClip[]` (supporting both core node TRS channels and
 * `KHR_animation_pointer` material PBR channels).
 */
export function decodeDocumentAnimations(doc: Document): ReversibleAnimationClip[] {
  const clips: ReversibleAnimationClip[] = [];

  for (const animation of doc.getRoot().listAnimations()) {
    const name = animation.getName();
    const extras = animation.getExtras() as
      | { usegpu?: { loop?: unknown; mirror?: unknown } }
      | undefined;
    const loop = typeof extras?.usegpu?.loop === "boolean" ? extras.usegpu.loop : undefined;
    const mirror = typeof extras?.usegpu?.mirror === "boolean" ? extras.usegpu.mirror : undefined;

    const nodeTracks: NodeAnimationTrack[] = [];
    const materialTracks: MaterialAnimationTrack[] = [];

    for (const channel of animation.listChannels()) {
      const sampler = channel.getSampler();
      if (!sampler) {
        throw new Error(`Animation "${name}": channel is missing a sampler`);
      }

      const targetPath = channel.getTargetPath() as string | null;
      const pointerExt = channel.getExtension<AnimationPointer>(KHR_ANIMATION_POINTER);

      if (targetPath === "pointer" || pointerExt) {
        if (!pointerExt) {
          throw new Error(
            `Animation "${name}": encountered "pointer" channel without KHR_animation_pointer extension (register KHRAnimationPointer on WebIO)`,
          );
        }

        let targetMaterial = pointerExt.getTargetMaterial();
        let matSuffix = pointerExt.getMaterialPath();
        if (!targetMaterial || !matSuffix) {
          const match = MATERIAL_POINTER_RE.exec(pointerExt.getPointer());
          if (!match) {
            throw new Error(
              `Animation "${name}": unsupported KHR_animation_pointer target "${pointerExt.getPointer()}"`,
            );
          }
          targetMaterial = doc.getRoot().listMaterials()[Number(match[1])] ?? null;
          matSuffix = match[2];
        }

        if (!targetMaterial) {
          throw new Error(
            `Animation "${name}": KHR_animation_pointer target "${pointerExt.getPointer()}" references missing material`,
          );
        }

        const matProp = POINTER_SUFFIX_TO_MATERIAL_PROP[matSuffix];
        if (!matProp) {
          throw new Error(
            `Animation "${name}": unsupported material pointer property "${matSuffix}"`,
          );
        }

        const targetMaterialName = targetMaterial.getName();
        if (!targetMaterialName) {
          throw new Error(
            `Animation "${name}": animated material at "${pointerExt.getPointer()}" has no name`,
          );
        }

        const expectedComponents = matProp === "albedo" ? 4 : matProp === "emissive" ? 3 : 1;
        const unpacked = unpackSampler(
          sampler,
          expectedComponents,
          `Animation "${name}" material "${targetMaterialName}.${matProp}"`,
        );

        if (matProp === "albedo") {
          materialTracks.push({
            targetMaterialName,
            prop: "albedo",
            ease: unpacked.ease,
            keyframes: unpacked.times.map((time, i) => ({
              time,
              value: [
                unpacked.values[i][0],
                unpacked.values[i][1],
                unpacked.values[i][2],
                unpacked.values[i][3],
              ] as Vec4,
            })),
          });
        } else if (matProp === "emissive") {
          materialTracks.push({
            targetMaterialName,
            prop: "emissive",
            ease: unpacked.ease,
            keyframes: unpacked.times.map((time, i) => ({
              time,
              value: [unpacked.values[i][0], unpacked.values[i][1], unpacked.values[i][2]] as Vec3,
            })),
          });
        } else {
          materialTracks.push({
            targetMaterialName,
            prop: matProp,
            ease: unpacked.ease,
            keyframes: unpacked.times.map((time, i) => ({
              time,
              value: unpacked.values[i][0],
            })),
          });
        }
        continue;
      }

      if (!targetPath) {
        throw new Error(`Animation "${name}": channel is missing targetPath`);
      }

      const nodeProp = GLTF_PATH_TO_NODE_PROP[targetPath];
      if (!nodeProp) {
        throw new Error(
          `Animation "${name}": targetPath "${targetPath}" is outside the reversible subset`,
        );
      }

      const targetNode = channel.getTargetNode();
      if (!targetNode) {
        throw new Error(`Animation "${name}": node channel "${targetPath}" is missing targetNode`);
      }

      const targetNodeName = targetNode.getName();
      if (!targetNodeName) {
        throw new Error(`Animation "${name}": animated node for "${targetPath}" has no name`);
      }

      const expectedComponents = nodeProp === "quaternion" ? 4 : 3;
      const unpacked = unpackSampler(
        sampler,
        expectedComponents,
        `Animation "${name}" node "${targetNodeName}.${nodeProp}"`,
      );

      if (nodeProp === "quaternion") {
        nodeTracks.push({
          targetNodeName,
          prop: "quaternion",
          ease: unpacked.ease,
          keyframes: unpacked.times.map((time, i) => ({
            time,
            value: [
              unpacked.values[i][0],
              unpacked.values[i][1],
              unpacked.values[i][2],
              unpacked.values[i][3],
            ] as Vec4,
          })),
        });
      } else {
        nodeTracks.push({
          targetNodeName,
          prop: nodeProp,
          ease: unpacked.ease,
          keyframes: unpacked.times.map((time, i) => ({
            time,
            value: [unpacked.values[i][0], unpacked.values[i][1], unpacked.values[i][2]] as Vec3,
          })),
        });
      }
    }

    const clip: ReversibleAnimationClip = {
      name,
      ...(loop !== undefined ? { loop } : {}),
      ...(mirror !== undefined ? { mirror } : {}),
      nodeTracks,
      materialTracks,
    };
    validateAnimationClip(clip);
    clips.push(clip);
  }

  return clips;
}

// ---------------------------------------------------------------------------
// Lowering to Use.GPU `<Animate>` Props
// ---------------------------------------------------------------------------

function cloneValue<T extends number | Vec3 | Vec4>(v: T): T {
  return (Array.isArray(v) ? [...v] : v) as T;
}

function cloneKeyframe<T extends number | Vec3 | Vec4>(
  kf: ReversibleKeyframe<T>,
): ReversibleKeyframe<T> {
  return { time: kf.time, value: cloneValue(kf.value) };
}

function getClipDuration(clip: ReversibleAnimationClip): number {
  let maxTime = 0;
  for (const track of clip.nodeTracks) {
    const last = track.keyframes[track.keyframes.length - 1];
    if (last && last.time > maxTime) maxTime = last.time;
  }
  for (const track of clip.materialTracks) {
    const last = track.keyframes[track.keyframes.length - 1];
    if (last && last.time > maxTime) maxTime = last.time;
  }
  return maxTime;
}

function lowerTrackKeyframes<T extends number | Vec3 | Vec4>(
  keyframes: ReversibleKeyframe<T>[],
  trackEase: ReversibleEase,
  groupEase: ReversibleEase,
  clipDuration: number,
): Keyframe<T>[] {
  const needsPerFrameEase = trackEase !== groupEase;

  // `@use-gpu/frame` `<Animate>` indexes `keyframes[i + 1]` in `evaluateKeyframe`,
  // so 1-keyframe constant tracks are lowered to a 2-point hold pair to avoid
  // runtime crashes when spread onto `<Animate>`.
  if (keyframes.length === 1) {
    const only = keyframes[0];
    const endTime = clipDuration > only.time ? clipDuration : only.time + 1e-6;
    return [
      { time: only.time, value: cloneValue(only.value), ease: "hold" },
      { time: endTime, value: cloneValue(only.value), ease: "hold" },
    ];
  }

  return keyframes.map((kf) => ({
    time: kf.time,
    value: cloneValue(kf.value),
    ...(needsPerFrameEase ? { ease: trackEase } : {}),
  }));
}

/**
 * Lower a `ReversibleAnimationClip` into ready-to-spread `@use-gpu/frame`
 * `<Animate>` prop bundles keyed by `nodeName` and `materialName`.
 *
 * Each bundle carries:
 * - `tracks`: prop-keyed keyframe arrays (`position`/`quaternion`/`scale` or
 *   `albedo`/`roughness`/`metalness`/`emissive`)
 * - `types`: explicit `EaseType` map (`quaternion: 'quat'`, all others `'number'`)
 * - `ease`: explicit base ease (never relying on `<Animate>`'s `'cosine'` default),
 *   with per-keyframe `ease` overrides when tracks on the same target mix eases
 * - `duration`: unified clip duration so all wrappers stay phase-locked
 * - `loop` / `mirror`: forwarded when defined on the clip
 */
export function clipToUseGpuAnimateProps(clip: ReversibleAnimationClip): LoweredClipAnimateProps {
  validateAnimationClip(clip);

  const duration = getClipDuration(clip);
  const nodes: Record<string, UseGpuAnimateNodeProps> = {};
  const materials: Record<string, UseGpuAnimateMaterialProps> = {};

  // Group node tracks by targetNodeName.
  const nodeGroups = new Map<string, NodeAnimationTrack[]>();
  for (const track of clip.nodeTracks) {
    const list = nodeGroups.get(track.targetNodeName);
    if (list) list.push(track);
    else nodeGroups.set(track.targetNodeName, [track]);
  }

  for (const [nodeName, tracks] of nodeGroups) {
    const groupEase = tracks[0].ease;
    const loweredTracks: UseGpuNodeTrackMap = {};
    const loweredTypes: UseGpuNodeTrackTypes = {};

    for (const track of tracks) {
      if (track.prop === "quaternion") {
        loweredTracks.quaternion = lowerTrackKeyframes(
          track.keyframes,
          track.ease,
          groupEase,
          duration,
        );
        loweredTypes.quaternion = "quat";
      } else if (track.prop === "position") {
        loweredTracks.position = lowerTrackKeyframes(
          track.keyframes,
          track.ease,
          groupEase,
          duration,
        );
        loweredTypes.position = "number";
      } else {
        loweredTracks.scale = lowerTrackKeyframes(track.keyframes, track.ease, groupEase, duration);
        loweredTypes.scale = "number";
      }
    }

    nodes[nodeName] = {
      tracks: loweredTracks,
      types: loweredTypes,
      ease: groupEase,
      ...(clip.loop !== undefined ? { loop: clip.loop } : {}),
      ...(clip.mirror !== undefined ? { mirror: clip.mirror } : {}),
      duration,
    };
  }

  // Group material tracks by targetMaterialName.
  const materialGroups = new Map<string, MaterialAnimationTrack[]>();
  for (const track of clip.materialTracks) {
    const list = materialGroups.get(track.targetMaterialName);
    if (list) list.push(track);
    else materialGroups.set(track.targetMaterialName, [track]);
  }

  for (const [materialName, tracks] of materialGroups) {
    const groupEase = tracks[0].ease;
    const loweredTracks: UseGpuMaterialTrackMap = {};
    const loweredTypes: UseGpuMaterialTrackTypes = {};

    for (const track of tracks) {
      if (track.prop === "albedo") {
        loweredTracks.albedo = lowerTrackKeyframes(
          track.keyframes,
          track.ease,
          groupEase,
          duration,
        );
        loweredTypes.albedo = "number";
      } else if (track.prop === "emissive") {
        loweredTracks.emissive = lowerTrackKeyframes(
          track.keyframes,
          track.ease,
          groupEase,
          duration,
        );
        loweredTypes.emissive = "number";
      } else if (track.prop === "roughness") {
        loweredTracks.roughness = lowerTrackKeyframes(
          track.keyframes,
          track.ease,
          groupEase,
          duration,
        );
        loweredTypes.roughness = "number";
      } else {
        loweredTracks.metalness = lowerTrackKeyframes(
          track.keyframes,
          track.ease,
          groupEase,
          duration,
        );
        loweredTypes.metalness = "number";
      }
    }

    materials[materialName] = {
      tracks: loweredTracks,
      types: loweredTypes,
      ease: groupEase,
      ...(clip.loop !== undefined ? { loop: clip.loop } : {}),
      ...(clip.mirror !== undefined ? { mirror: clip.mirror } : {}),
      duration,
    };
  }

  return {
    name: clip.name,
    duration,
    nodes,
    materials,
  };
}

// ---------------------------------------------------------------------------
// High-Level GLB Convenience Helpers
// ---------------------------------------------------------------------------

function resolveAnimationSafeOptimizeTransforms(
  optimize: BuildGlbOptions["optimize"],
): Transform[] {
  if (optimize === false) return [];

  const opts: GlbOptimizeOptions =
    optimize === undefined
      ? { dedup: true, prune: true, weld: false }
      : optimize === true
        ? { weld: true, dedup: true, prune: true }
        : optimize;

  const transforms: Transform[] = [];
  if (opts.weld) transforms.push(weld());
  // Preserve distinct material names so independently animated materials with
  // identical initial resting factors are never merged together.
  if (opts.dedup) transforms.push(dedup({ keepUniqueNames: true }));
  if (opts.prune) transforms.push(prune({ keepAttributes: true }));
  return transforms;
}

/**
 * Build a binary glTF 2.0 (`.glb`) asset containing both meshes (via `buildGlb`)
 * and one or more `ReversibleAnimationClip`s (core TRS + `KHR_animation_pointer`).
 */
export async function encodeAnimatedGlb(
  meshes: CapturedMeshSource,
  clips: ReversibleAnimationClip[],
  options?: BuildGlbOptions,
): Promise<BuiltGlbResult> {
  const hasMaterialTracks = clips.some((c) => c.materialTracks.length > 0);

  // When material tracks are present, run optimization with `keepUniqueNames`
  // before attaching clips so identically-initialized named materials stay distinct
  // and `prune()` does not drop `KHR_animation_pointer` channels.
  const built = hasMaterialTracks
    ? await buildGlb(meshes, { ...options, optimize: false })
    : await buildGlb(meshes, options);

  if (hasMaterialTracks) {
    const transforms = resolveAnimationSafeOptimizeTransforms(options?.optimize);
    if (transforms.length > 0) {
      await built.document.transform(...transforms);
      options?.signal?.throwIfAborted();
      built.metadata.materialCount = built.document.getRoot().listMaterials().length;
    }
  }

  for (const clip of clips) {
    attachClipToDocument(built.document, clip);
  }

  const io = createAnimatedGlbIO(options?.vertexLayout ?? "separate");
  const glb = await io.writeBinary(built.document);
  options?.signal?.throwIfAborted();

  return {
    ...built,
    glb,
    metadata: {
      ...built.metadata,
      hasAnimations: clips.length > 0,
    },
  };
}

/**
 * Decode a binary `.glb` buffer back into a `@gltf-transform/core` `Document`
 * (with `KHR_animation_pointer` registered) and its `ReversibleAnimationClip[]`.
 */
export async function decodeAnimatedGlb(glbBytes: Uint8Array): Promise<DecodedAnimatedGlb> {
  const io = createAnimatedGlbIO();
  const document = await io.readBinary(glbBytes);
  const clips = decodeDocumentAnimations(document);
  return { document, clips };
}
