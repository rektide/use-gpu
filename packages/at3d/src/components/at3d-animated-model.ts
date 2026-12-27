/**
 * `<At3dAnimatedModel>` — loads a binary `.glb` containing core glTF 2.0 node
 * TRS animations and/or `KHR_animation_pointer` material animations and renders
 * it as a canonical Use.GPU Live tree where `@use-gpu/frame` `<Animate>` wraps
 * `<Node>` and `<PBRMaterial>`.
 */

import type { GPUGeometry } from "@use-gpu/core";
import type { LC, LiveElement } from "@use-gpu/live";

import { Animate } from "@use-gpu/frame";
import { keyed, memo, use, useAwait, useCallback, useMemo, useVersion } from "@use-gpu/live";
import { Mesh, Node, Scene } from "@use-gpu/scene";
import { GeometryData, PBRMaterial } from "@use-gpu/workbench";

import type { LoweredClipAnimateProps, ReversibleAnimationClip } from "../animation";
import { extractAnimatedGlbScene } from "./animated-glb-extract";
import type {
  ExtractedAnimatedGlbScene,
  ExtractedGlbMaterial,
  ExtractedGlbNode,
  ExtractedGlbPrimitive,
} from "./animated-glb-extract";

export { extractAnimatedGlbScene };
export type {
  ExtractedAnimatedGlbScene,
  ExtractedGlbMaterial,
  ExtractedGlbNode,
  ExtractedGlbPrimitive,
};

export type At3dAnimatedModelLoadedInfo = {
  clips: ReversibleAnimationClip[];
  activeClip: ReversibleAnimationClip | null;
  activeLowered: LoweredClipAnimateProps | null;
  activeClipIndex: number;
  scene: ExtractedAnimatedGlbScene;
  nodeCount: number;
  primitiveCount: number;
};

export type At3dAnimatedModelProps = {
  /** Binary `.glb` payload (`Uint8Array` or `ArrayBuffer`). */
  data?: Uint8Array | ArrayBuffer;
  /** URL to fetch a binary `.glb` from when `data` is not supplied. */
  url?: string;
  /** Zero-based clip index to play (defaults to `0` when clips exist). */
  clipIndex?: number;
  /** Optional clip name override (takes precedence over `clipIndex`). */
  clipName?: string;
  /** Pause animation playback (default `false`). */
  paused?: boolean;
  /** Playback speed multiplier (default `1`). */
  speed?: number;
  /** Whether to inherit parent `<Node>` / `MatrixContext` transforms (default `true`). */
  inherit?: boolean;
  /** Fallback element shown while loading. */
  fallback?: LiveElement;
  /** Invoked once extracted or whenever the active clip selection changes. */
  onLoaded?: (info: At3dAnimatedModelLoadedInfo) => void;
  /** Invoked if fetching or decoding the `.glb` fails. */
  onError?: (error: Error) => void;
};

function toUint8Array(data: Uint8Array | ArrayBuffer): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

type AnimatedGlbPrimitiveViewProps = {
  primitive: ExtractedGlbPrimitive;
  lowered: LoweredClipAnimateProps | null;
  paused: boolean;
  speed: number;
};

const AnimatedGlbPrimitiveView: LC<AnimatedGlbPrimitiveViewProps> = memo(
  (props: AnimatedGlbPrimitiveViewProps) => {
    const { primitive, lowered, paused, speed } = props;
    const { geometry, hasNormals, materialName, material } = primitive;

    const isTransparent = material.alphaMode === "BLEND" || material.albedo[3] < 1;
    const side = material.doubleSided || isTransparent ? "both" : "front";

    const renderMesh = useCallback(
      (mesh: GPUGeometry) =>
        use(Mesh, {
          mesh,
          shaded: true,
          flat: !hasNormals,
          side,
          ...(isTransparent ? { mode: "transparent", blend: "alpha", depthWrite: false } : {}),
        }),
      [hasNormals, side, isTransparent],
    );

    const geometryElement = use(GeometryData, {
      ...geometry,
      render: renderMesh,
    });

    const pbrElement = use(PBRMaterial, {
      albedo: material.albedo,
      roughness: material.roughness,
      metalness: material.metalness,
      emissive: material.emissive,
      children: geometryElement,
    });

    const matAnim = materialName && lowered ? lowered.materials[materialName] : undefined;
    if (!matAnim) return pbrElement;

    return use(Animate, {
      ...matAnim,
      paused,
      speed,
      children: pbrElement,
    });
  },
  "AnimatedGlbPrimitiveView",
);

type AnimatedGlbNodeViewProps = {
  node: ExtractedGlbNode;
  lowered: LoweredClipAnimateProps | null;
  paused: boolean;
  speed: number;
};

export const AnimatedGlbNodeView: LC<AnimatedGlbNodeViewProps> = memo(
  (props: AnimatedGlbNodeViewProps) => {
    const { node, lowered, paused, speed } = props;

    const children: LiveElement[] = [];

    for (let i = 0; i < node.meshPrimitives.length; i++) {
      children.push(
        keyed(AnimatedGlbPrimitiveView, `${node.id}:prim:${i}`, {
          primitive: node.meshPrimitives[i],
          lowered,
          paused,
          speed,
        }),
      );
    }

    for (const child of node.children) {
      children.push(
        keyed(AnimatedGlbNodeView, child.id, {
          node: child,
          lowered,
          paused,
          speed,
        }),
      );
    }

    const nodeElement = use(Node, {
      position: node.translation,
      quaternion: node.rotation,
      scale: node.scale,
      children,
    });

    const nodeAnim = node.name && lowered ? lowered.nodes[node.name] : undefined;
    if (!nodeAnim) return nodeElement;

    return use(Animate, {
      ...nodeAnim,
      paused,
      speed,
      children: nodeElement,
    });
  },
  "AnimatedGlbNodeView",
);

export const At3dAnimatedModel: LC<At3dAnimatedModelProps> = memo(
  (props: At3dAnimatedModelProps) => {
    const {
      data,
      url,
      clipIndex = 0,
      clipName,
      paused = false,
      speed = 1,
      inherit = true,
      fallback = null,
      onLoaded,
      onError,
    } = props;

    const [extracted, error] = useAwait(async (): Promise<ExtractedAnimatedGlbScene | null> => {
      let bytes: Uint8Array | null = null;
      if (data != null) {
        bytes = toUint8Array(data);
      } else if (url) {
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`Failed to fetch GLB "${url}": ${res.status} ${res.statusText}`);
        }
        bytes = new Uint8Array(await res.arrayBuffer());
      }
      if (!bytes) return null;
      return extractAnimatedGlbScene(bytes);
    }, [data, url]);

    useMemo(() => {
      if (error && onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }, [error, onError]);

    const activeIndex = useMemo(() => {
      if (!extracted || extracted.clips.length === 0) return -1;
      if (clipName != null) {
        const found = extracted.clips.findIndex((c) => c.name === clipName);
        if (found >= 0) return found;
      }
      return clipIndex >= 0 && clipIndex < extracted.clips.length ? clipIndex : 0;
    }, [extracted, clipIndex, clipName]);

    const activeClip =
      extracted && activeIndex >= 0 ? (extracted.clips[activeIndex] ?? null) : null;
    const activeLowered =
      extracted && activeIndex >= 0 ? (extracted.loweredClips[activeIndex] ?? null) : null;

    useMemo(() => {
      if (extracted && onLoaded) {
        onLoaded({
          clips: extracted.clips,
          activeClip,
          activeLowered,
          activeClipIndex: activeIndex,
          scene: extracted,
          nodeCount: extracted.nodeCount,
          primitiveCount: extracted.primitiveCount,
        });
      }
    }, [extracted, activeClip, activeLowered, activeIndex, onLoaded]);

    const sceneVersion = useVersion(extracted);

    if (!extracted) return fallback;

    const sceneChildren = extracted.nodes.map((node) =>
      keyed(AnimatedGlbNodeView, `${sceneVersion}:${activeIndex}:${node.id}`, {
        node,
        lowered: activeLowered,
        paused,
        speed,
      }),
    );

    return keyed(Scene, `animated-scene:${sceneVersion}:${activeIndex}`, {
      inherit,
      children: sceneChildren,
    });
  },
  "At3dAnimatedModel",
);
