/**
 * `<At3dPrimitive>` — renders a `NormalizedPrimitiveEntity` inside a Use.GPU
 * `<Node>` using `<PBRMaterial>`, `<GeometryData>`, and `<Mesh shaded />`.
 */

import type { LC } from "@use-gpu/live";
import type { GPUGeometry } from "@use-gpu/core";

import { memo, use, useCallback, useMemo, useOne } from "@use-gpu/live";
import { parseColorOpacity } from "@use-gpu/parse";
import { GeometryData, PBRMaterial } from "@use-gpu/workbench";
import { Mesh, Node } from "@use-gpu/scene";

import { makePrimitiveGeometry } from "../primitives";
import type { NormalizedPrimitiveEntity } from "../types";

export type At3dPrimitiveProps = {
  entity: NormalizedPrimitiveEntity;
};

export const At3dPrimitive: LC<At3dPrimitiveProps> = memo((props: At3dPrimitiveProps) => {
  const { entity } = props;
  const { shape, material, transform } = entity;

  const geometry = useOne(() => makePrimitiveGeometry(shape), shape);
  const albedo = useMemo(
    () => parseColorOpacity(material.color, material.opacity),
    [material.color, material.opacity],
  );

  const isTransparent = material.opacity < 1;
  const side = shape === "plane" || isTransparent ? "both" : "front";

  const renderMesh = useCallback(
    (mesh: GPUGeometry) =>
      use(Mesh, {
        mesh,
        shaded: true,
        side,
        ...(isTransparent ? { mode: "transparent", blend: "alpha", depthWrite: false } : {}),
      }),
    [side, isTransparent],
  );

  return use(Node, {
    position: transform.position,
    rotation: transform.rotationDeg,
    scale: transform.scale,
    children: use(PBRMaterial, {
      albedo,
      roughness: material.roughness,
      metalness: material.metalness,
      children: use(GeometryData, {
        ...geometry,
        render: renderMesh,
      }),
    }),
  });
}, "At3dPrimitive");
