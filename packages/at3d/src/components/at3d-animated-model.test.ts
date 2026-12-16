/// <reference types="@webgpu/types" />
import { describe, expect, it } from "vitest";

import { encodeAnimatedGlb, makeAxisSpinKeyframes } from "../animation";
import type { ReversibleAnimationClip } from "../animation";
import { buildGlb } from "../glb";
import type { CapturedMaterial, CapturedMesh } from "../glb";
import type { Vec3 } from "../types";
import { extractAnimatedGlbScene } from "./animated-glb-extract";

function makeTrianglePrismMesh(params: {
  name: string;
  sideLength: number;
  depth: number;
  material: CapturedMaterial;
}): CapturedMesh {
  const { name, sideLength: s, depth, material } = params;
  const h = (Math.sqrt(3) / 2) * s;
  const zFront = depth / 2;
  const zBack = -depth / 2;
  const yTop = h / 2;
  const yBot = -h / 2;
  const xHalf = s / 2;

  const fTop: Vec3 = [0, yTop, zFront];
  const fLeft: Vec3 = [-xHalf, yBot, zFront];
  const fRight: Vec3 = [xHalf, yBot, zFront];
  const bTop: Vec3 = [0, yTop, zBack];
  const bLeft: Vec3 = [-xHalf, yBot, zBack];
  const bRight: Vec3 = [xHalf, yBot, zBack];

  const tris: [Vec3, Vec3, Vec3][] = [
    [fLeft, fRight, fTop],
    [bRight, bLeft, bTop],
    [bLeft, bRight, fRight],
    [bLeft, fRight, fLeft],
    [fRight, bRight, bTop],
    [fRight, bTop, fTop],
    [bLeft, fLeft, fTop],
    [bLeft, fTop, bTop],
  ];

  const positions = new Float32Array(tris.length * 9);
  const normals = new Float32Array(tris.length * 9);
  const uvs = new Float32Array(tris.length * 6);

  for (let t = 0; t < tris.length; t++) {
    const [p0, p1, p2] = tris[t];
    const e1x = p1[0] - p0[0];
    const e1y = p1[1] - p0[1];
    const e1z = p1[2] - p0[2];
    const e2x = p2[0] - p0[0];
    const e2y = p2[1] - p0[1];
    const e2z = p2[2] - p0[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz) || 1;
    const verts = [p0, p1, p2];
    const uvCoords: [number, number][] = [
      [0, 0],
      [1, 0],
      [0.5, 1],
    ];
    for (let v = 0; v < 3; v++) {
      const pBase = t * 9 + v * 3;
      positions[pBase] = verts[v][0];
      positions[pBase + 1] = verts[v][1];
      positions[pBase + 2] = verts[v][2];
      normals[pBase] = nx / len;
      normals[pBase + 1] = ny / len;
      normals[pBase + 2] = nz / len;
      const uBase = t * 6 + v * 2;
      uvs[uBase] = uvCoords[v][0];
      uvs[uBase + 1] = uvCoords[v][1];
    }
  }

  return {
    name,
    primitives: [{ positions, normals, uvs, material }],
  };
}

describe("extractAnimatedGlbScene", () => {
  it("extracts an awakening GLB with CPUGeometry and KHR_animation_pointer material tracks", async () => {
    const awakeningClip: ReversibleAnimationClip = {
      name: "Awakening",
      loop: true,
      mirror: true,
      nodeTracks: [
        {
          targetNodeName: "BlackTriangle",
          prop: "quaternion",
          ease: "linear",
          keyframes: makeAxisSpinKeyframes([0, 1, 0], 6, 1, 4),
        },
      ],
      materialTracks: [
        {
          targetMaterialName: "AwakeningSurface",
          prop: "albedo",
          ease: "cosine",
          keyframes: [
            { time: 0, value: [0.02, 0.02, 0.02, 1] },
            { time: 3, value: [0.04, 0.045, 0.07, 1] },
            { time: 6, value: [0.96, 0.77, 0.22, 1] },
          ],
        },
        {
          targetMaterialName: "AwakeningSurface",
          prop: "roughness",
          ease: "cosine",
          keyframes: [
            { time: 0, value: 0.96 },
            { time: 3, value: 0.14 },
            { time: 6, value: 0.18 },
          ],
        },
        {
          targetMaterialName: "AwakeningSurface",
          prop: "metalness",
          ease: "cosine",
          keyframes: [
            { time: 0, value: 0.0 },
            { time: 3, value: 0.65 },
            { time: 6, value: 0.92 },
          ],
        },
        {
          targetMaterialName: "AwakeningSurface",
          prop: "emissive",
          ease: "cosine",
          keyframes: [
            { time: 0, value: [0, 0, 0] },
            { time: 3, value: [0.01, 0.01, 0.02] },
            { time: 6, value: [0.22, 0.14, 0.02] },
          ],
        },
      ],
    };

    const built = await encodeAnimatedGlb(
      [
        makeTrianglePrismMesh({
          name: "BlackTriangle",
          sideLength: 1.5,
          depth: 0.14,
          material: {
            name: "AwakeningSurface",
            baseColorFactor: [0.02, 0.02, 0.02, 1],
            metallicFactor: 0.0,
            roughnessFactor: 0.96,
            emissiveFactor: [0, 0, 0],
          },
        }),
      ],
      [awakeningClip],
      { name: "AwakeningBlackTriangle" },
    );

    const scene = await extractAnimatedGlbScene(built.glb);
    expect(scene.nodeCount).toBe(1);
    expect(scene.primitiveCount).toBe(1);
    expect(scene.nodes).toHaveLength(1);

    const node = scene.nodes[0];
    expect(node.name).toBe("BlackTriangle");
    expect(node.meshPrimitives).toHaveLength(1);

    const prim = node.meshPrimitives[0];
    expect(prim.materialName).toBe("AwakeningSurface");
    expect(prim.hasNormals).toBe(true);
    expect(prim.material.albedo[0]).toBeCloseTo(0.02, 5);
    expect(prim.material.albedo[3]).toBeCloseTo(1.0, 5);
    expect(prim.material.roughness).toBeCloseTo(0.96, 5);
    expect(prim.material.metalness).toBeCloseTo(0.0, 5);
    expect(prim.material.emissive).toEqual([0, 0, 0]);

    // Verify Use.GPU CPUGeometry vec4<f32> padding convention
    const { geometry } = prim;
    expect(geometry.count).toBe(24);
    expect(geometry.formats.positions).toBe("vec4<f32>");
    expect(geometry.formats.normals).toBe("vec4<f32>");
    expect(geometry.formats.uvs).toBe("vec4<f32>");
    expect(geometry.attributes.positions.length).toBe(24 * 4);
    expect(geometry.attributes.normals!.length).toBe(24 * 4);
    expect(geometry.attributes.uvs!.length).toBe(24 * 4);

    // Every position w == 1, every normal w == 0, every uv z == 0 && w == 0
    for (let i = 0; i < 24; i++) {
      expect(geometry.attributes.positions[i * 4 + 3]).toBe(1);
      expect(geometry.attributes.normals![i * 4 + 3]).toBe(0);
      expect(geometry.attributes.uvs![i * 4 + 2]).toBe(0);
      expect(geometry.attributes.uvs![i * 4 + 3]).toBe(0);
    }

    // Verify decoded animation clip & lowered <Animate> props
    expect(scene.clips).toHaveLength(1);
    const clip = scene.clips[0];
    expect(clip.name).toBe("Awakening");
    expect(clip.loop).toBe(true);
    expect(clip.mirror).toBe(true);
    expect(clip.nodeTracks).toHaveLength(1);
    expect(clip.materialTracks).toHaveLength(4);

    const lowered = scene.loweredClips[0];
    expect(lowered.duration).toBeCloseTo(6, 5);
    expect(lowered.nodes["BlackTriangle"]).toBeDefined();
    expect(lowered.nodes["BlackTriangle"].types).toEqual({ quaternion: "quat" });
    expect(lowered.nodes["BlackTriangle"].ease).toBe("linear");
    expect(lowered.nodes["BlackTriangle"].tracks.quaternion).toHaveLength(5);

    const matAnim = lowered.materials["AwakeningSurface"];
    expect(matAnim).toBeDefined();
    expect(matAnim.ease).toBe("cosine");
    expect(matAnim.loop).toBe(true);
    expect(matAnim.mirror).toBe(true);
    expect(matAnim.types).toEqual({
      albedo: "number",
      roughness: "number",
      metalness: "number",
      emissive: "number",
    });
    expect(matAnim.tracks.albedo).toHaveLength(3);
    expect(matAnim.tracks.roughness).toHaveLength(3);
    expect(matAnim.tracks.metalness).toHaveLength(3);
    expect(matAnim.tracks.emissive).toHaveLength(3);
  });

  it("extracts a 3-node animated Triforce GLB with individual spins and golden emissive pulse", async () => {
    const pieceSide = 1.0;
    const pieceHeight = (Math.sqrt(3) / 2) * pieceSide;
    const goldMat: CapturedMaterial = {
      name: "TriforceGold",
      baseColorFactor: [0.96, 0.77, 0.22, 1.0],
      metallicFactor: 0.92,
      roughnessFactor: 0.18,
      emissiveFactor: [0.14, 0.09, 0.01],
    };

    const powerRest: Vec3 = [0, pieceHeight / 2, 0];
    const wisdomRest: Vec3 = [-pieceSide / 2, -pieceHeight / 2, 0];
    const courageRest: Vec3 = [pieceSide / 2, -pieceHeight / 2, 0];
    const spread = 0.45;

    const triforceClip: ReversibleAnimationClip = {
      name: "TriforceSpinAndBreathe",
      loop: true,
      nodeTracks: [
        {
          targetNodeName: "Power",
          prop: "quaternion",
          ease: "linear",
          keyframes: makeAxisSpinKeyframes([0, 1, 0], 4, 1, 4),
        },
        {
          targetNodeName: "Power",
          prop: "position",
          ease: "cosine",
          keyframes: [
            { time: 0, value: powerRest },
            { time: 2, value: [powerRest[0], powerRest[1] + spread, 0] },
            { time: 4, value: powerRest },
          ],
        },
        {
          targetNodeName: "Wisdom",
          prop: "quaternion",
          ease: "linear",
          keyframes: makeAxisSpinKeyframes([0, -1, 0], 4, 1, 4),
        },
        {
          targetNodeName: "Wisdom",
          prop: "position",
          ease: "cosine",
          keyframes: [
            { time: 0, value: wisdomRest },
            { time: 2, value: [wisdomRest[0] - spread * 0.866, wisdomRest[1] - spread * 0.5, 0] },
            { time: 4, value: wisdomRest },
          ],
        },
        {
          targetNodeName: "Courage",
          prop: "quaternion",
          ease: "linear",
          keyframes: makeAxisSpinKeyframes([0, 1, 0], 4, 1, 4),
        },
        {
          targetNodeName: "Courage",
          prop: "position",
          ease: "cosine",
          keyframes: [
            { time: 0, value: courageRest },
            { time: 2, value: [courageRest[0] + spread * 0.866, courageRest[1] - spread * 0.5, 0] },
            { time: 4, value: courageRest },
          ],
        },
      ],
      materialTracks: [
        {
          targetMaterialName: "TriforceGold",
          prop: "emissive",
          ease: "cosine",
          keyframes: [
            { time: 0, value: [0.1, 0.06, 0.01] },
            { time: 2, value: [0.35, 0.24, 0.03] },
            { time: 4, value: [0.1, 0.06, 0.01] },
          ],
        },
      ],
    };

    const built = await encodeAnimatedGlb(
      [
        {
          ...makeTrianglePrismMesh({
            name: "Power",
            sideLength: pieceSide,
            depth: 0.22,
            material: goldMat,
          }),
          translation: powerRest,
        },
        {
          ...makeTrianglePrismMesh({
            name: "Wisdom",
            sideLength: pieceSide,
            depth: 0.22,
            material: goldMat,
          }),
          translation: wisdomRest,
        },
        {
          ...makeTrianglePrismMesh({
            name: "Courage",
            sideLength: pieceSide,
            depth: 0.22,
            material: goldMat,
          }),
          translation: courageRest,
        },
      ],
      [triforceClip],
      { name: "TriforceAnimated" },
    );

    const scene = await extractAnimatedGlbScene(built.glb);
    expect(scene.nodeCount).toBe(3);
    expect(scene.primitiveCount).toBe(3);
    expect(scene.nodes.map((n) => n.name)).toEqual(["Power", "Wisdom", "Courage"]);

    for (const node of scene.nodes) {
      expect(node.meshPrimitives).toHaveLength(1);
      expect(node.meshPrimitives[0].materialName).toBe("TriforceGold");
      expect(node.meshPrimitives[0].geometry.count).toBe(24);
    }

    expect(scene.clips).toHaveLength(1);
    const clip = scene.clips[0];
    expect(clip.name).toBe("TriforceSpinAndBreathe");
    expect(clip.loop).toBe(true);
    expect(clip.nodeTracks).toHaveLength(6);
    expect(clip.materialTracks).toHaveLength(1);

    const lowered = scene.loweredClips[0];
    expect(lowered.duration).toBeCloseTo(4, 5);
    for (const name of ["Power", "Wisdom", "Courage"]) {
      const nodeAnim = lowered.nodes[name];
      expect(nodeAnim).toBeDefined();
      expect(nodeAnim.ease).toBe("linear");
      expect(nodeAnim.loop).toBe(true);
      expect(nodeAnim.types).toEqual({ quaternion: "quat", position: "number" });
      expect(nodeAnim.tracks.quaternion).toHaveLength(5);
      expect(nodeAnim.tracks.position).toHaveLength(3);
      expect(nodeAnim.tracks.position![0].ease).toBe("cosine");
    }

    const matAnim = lowered.materials["TriforceGold"];
    expect(matAnim).toBeDefined();
    expect(matAnim.ease).toBe("cosine");
    expect(matAnim.tracks.emissive).toHaveLength(3);
  });

  it("extracts static GLBs cleanly with 0 clips (supports arbitrary local GLB preview)", async () => {
    const built = await buildGlb(
      [
        makeTrianglePrismMesh({
          name: "BlackTriangle",
          sideLength: 1.5,
          depth: 0.14,
          material: {
            name: "Obsidian",
            baseColorFactor: [0.03, 0.03, 0.045, 1],
            metallicFactor: 0.65,
            roughnessFactor: 0.16,
          },
        }),
      ],
      { name: "BlackTriangle", optimize: { dedup: true, prune: true } },
    );

    const scene = await extractAnimatedGlbScene(built.glb);
    expect(scene.nodeCount).toBe(1);
    expect(scene.primitiveCount).toBe(1);
    expect(scene.clips).toEqual([]);
    expect(scene.loweredClips).toEqual([]);
    expect(scene.nodes[0].name).toBe("BlackTriangle");
    expect(scene.nodes[0].meshPrimitives[0].materialName).toBe("Obsidian");
  });

  it("extracts indexed geometry and COLOR_0 vertex colors into CPUGeometry", async () => {
    const built = await buildGlb([
      {
        name: "ColoredQuad",
        primitives: [
          {
            positions: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
            colors: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1]),
            indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
            material: { name: "VertexLit", doubleSided: true },
          },
        ],
      },
    ]);

    const scene = await extractAnimatedGlbScene(built.glb);
    const prim = scene.nodes[0].meshPrimitives[0];
    expect(prim.hasNormals).toBe(false);
    expect(prim.material.doubleSided).toBe(true);
    expect(prim.geometry.count).toBe(6);
    expect(prim.geometry.formats.indices).toBe("u16");
    expect(prim.geometry.formats.colors).toBe("vec4<f32>");
    expect(Array.from(prim.geometry.attributes.indices!)).toEqual([0, 1, 2, 0, 2, 3]);
    // RGB colors padded with alpha = 1
    expect(prim.geometry.attributes.colors![3]).toBe(1);
    expect(prim.geometry.attributes.colors![7]).toBe(1);
  });
});
