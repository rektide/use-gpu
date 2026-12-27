import { describe, expect, it, vi } from "vitest";
import type { LC, LiveElement, LiveFiber } from "@use-gpu/live";
import { renderSync, unmount, use } from "@use-gpu/live";
import { Mesh, Node } from "@use-gpu/scene";
import { GeometryData, PBRMaterial } from "@use-gpu/workbench";
import type { GeometryDataProps } from "@use-gpu/workbench";

import { buildGlb } from "../core";
import type { CapturedMesh } from "../core";
import { extractAnimatedGlbScene } from "./animated-glb-extract";
import { At3dGeneratedModel } from "./at3d-generated-model";

// Exercise the real Live host and AT3D node/primitive views up to the GPU boundary.
vi.mock("@use-gpu/scene", () => ({
  Node: ({ children }: { children: LiveElement }) => children,
  Mesh: () => null,
}));
vi.mock("@use-gpu/workbench", () => ({
  PBRMaterial: ({ children }: { children: LiveElement }) => children,
  GeometryData: ({ render }: GeometryDataProps) => render!({ attributes: {} }),
}));

function mounted<P>(root: LiveFiber<any>, component: LC<P>): P[] {
  const props: P[] = [];
  function visit(fiber: LiveFiber<any>) {
    if (fiber.f === component) props.push(fiber.args![0]);
    if (fiber.mount) visit(fiber.mount);
    fiber.mounts?.forEach(visit);
  }
  visit(root);
  return props;
}

function piece(x: number): CapturedMesh {
  return {
    name: "step",
    translation: [x, 0, 0],
    rotation: [0, 0, 2, 0],
    scale: [2, 1, 1],
    primitives: [
      { positions: new Float32Array(9) },
      {
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]),
        positionStride: 3,
        topology: "triangle-strip",
        colors: new Float32Array(12).fill(0.5),
        material: { baseColorFactor: [0.5, 0.25, 0, 1], roughnessFactor: 0.2, doubleSided: true },
      },
    ],
  };
}

describe("At3dGeneratedModel", () => {
  it("renders before completion, matching GLB geometry and retaining duplicate names on failure", async () => {
    const { glb } = await buildGlb([piece(1)]);
    const [expected] = (await extractAnimatedGlbScene(glb)).nodes;
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const error = new Error("missing stone");
    async function* steps() {
      yield piece(1);
      await gate;
      yield piece(2);
      throw error;
    }
    const onError = vi.fn();
    const source = steps();
    const root = renderSync(use(At3dGeneratedModel, { source, onError }));
    try {
      await expect.poll(() => mounted(root, Node)).toHaveLength(1);
      expect(mounted(root, Node)[0]).toMatchObject({
        position: expected.translation,
        quaternion: expected.rotation,
        scale: expected.scale,
      });
      expect(mounted(root, GeometryData)).toMatchObject([expected.meshPrimitives[0].geometry]);
      expect(mounted(root, PBRMaterial)[0]).toMatchObject({
        albedo: [0.5, 0.25, 0, 1],
        roughness: 0.2,
        metalness: 1,
      });
      expect(mounted(root, Mesh)[0]).toMatchObject({ flat: true, shaded: true, side: "both" });
      expect(onError).not.toHaveBeenCalled();
      resume();
      await expect.poll(() => onError.mock.calls).toEqual([[error]]);
      expect(mounted(root, Node).map((node) => node.position)).toEqual([
        [1, 0, 0],
        [2, 0, 0],
      ]);
    } finally {
      unmount(root);
    }
  });

  it("releases sources on replacement and unmount, ignoring stale yields and failures", async () => {
    const closed: number[] = [];
    const onError = vi.fn();
    const source = (x: number) =>
      async function* (signal: AbortSignal) {
        try {
          yield piece(x);
          await new Promise<void>((resolve) => {
            signal.addEventListener("abort", () => resolve(), { once: true });
          });
          yield piece(-1);
        } finally {
          closed.push(x);
        }
      };
    const first = source(1);
    const root = renderSync(use(At3dGeneratedModel, { source: first, onError }));
    try {
      await expect.poll(() => mounted(root, Node)).toHaveLength(1);
      renderSync(use(At3dGeneratedModel, { source: first, onError }), root);
      expect(closed).toEqual([]);
      renderSync(use(At3dGeneratedModel, { source: source(2), onError }), root);
      expect(mounted(root, Node)).toHaveLength(0);
      await expect
        .poll(() => mounted(root, Node).map((node) => node.position))
        .toEqual([[2, 0, 0]]);
      expect(closed).toEqual([1]);
    } finally {
      unmount(root);
    }
    await expect.poll(() => closed).toEqual([1, 2]);
    expect(onError).not.toHaveBeenCalled();
  });
});
