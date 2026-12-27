/**
 * `<At3dScene>` — renders an `At3dBundle` or `At3dSceneRecord` (+ resolved
 * model map) as a composable Use.GPU `<Scene>` containing lights, inline
 * primitives, and glTF/GLB models.
 */

import type { LC, LiveElement } from "@use-gpu/live";

import { keyed, memo, use, useMemo } from "@use-gpu/live";
import { Node, Scene } from "@use-gpu/scene";

import { normalizeAt3dScene } from "../scene";
import { resolveBundleModel } from "../source";
import type { ResolvedModelAsset } from "../source";
import type { At3dBundle, At3dSceneRecord, AtUri, NormalizedScene } from "../types";

import { At3dLight, type At3dLightProps } from "./at3d-light";
import { At3dModel } from "./at3d-model";
import { At3dPrimitive } from "./at3d-primitive";

export type At3dSceneProps = {
  /** Self-contained in-memory `At3dBundle` (provides both scene and model blobs). */
  bundle?: At3dBundle;
  /** Standalone `app.at3d.scene` record (overrides `bundle.scene` when provided). */
  scene?: At3dSceneRecord;
  /** Pre-resolved `app.at3d.model` assets keyed by AT URI (checked before `bundle`). */
  models?: Record<AtUri, ResolvedModelAsset>;
  /** Enable directional lights marked `castShadow` in a `<Pass lights shadows>`. */
  directionalShadowMap?: At3dLightProps["directionalShadowMap"];
  /** Fallback element shown while models load (or when no scene is provided). */
  fallback?: LiveElement;
  /** Whether to inherit parent `<Node>` / `MatrixContext` transforms (default `true`). */
  inherit?: boolean;
  /** Invoked whenever the normalized scene IR changes. */
  onNormalized?: (scene: NormalizedScene) => void;
};

export const At3dScene: LC<At3dSceneProps> = memo((props: At3dSceneProps) => {
  const { bundle, scene, models, fallback = null, inherit = true, onNormalized } = props;

  const sceneRecord = scene ?? bundle?.scene;

  const normalized = useMemo(
    () => (sceneRecord ? normalizeAt3dScene(sceneRecord) : null),
    [sceneRecord],
  );

  useMemo(() => {
    if (normalized && onNormalized) {
      onNormalized(normalized);
    }
  }, [normalized, onNormalized]);

  if (!normalized) return fallback;

  const children: LiveElement[] = [];

  for (const light of normalized.lights) {
    children.push(
      keyed(At3dLight, light.id, { light, directionalShadowMap: props.directionalShadowMap }),
    );
  }

  for (const entity of normalized.entities) {
    if (!entity.visible) continue;

    if (entity.kind === "primitive") {
      children.push(keyed(At3dPrimitive, entity.id, { entity }));
      continue;
    }

    const asset =
      models?.[entity.modelRef] ?? (bundle ? resolveBundleModel(bundle, entity.modelRef) : null);

    if (!asset || (!asset.glb && !asset.externalUrl)) continue;

    children.push(
      keyed(Node, entity.id, {
        position: entity.transform.position,
        rotation: entity.transform.rotationDeg,
        scale: entity.transform.scale,
        children: use(At3dModel, {
          data: asset.glb,
          url: asset.glb ? undefined : asset.externalUrl,
          fallback,
        }),
      }),
    );
  }

  return use(Scene, { inherit, children });
}, "At3dScene");
