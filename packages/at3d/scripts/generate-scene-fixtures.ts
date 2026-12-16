/**
 * Generate on-disk `app.at3d.*` + `.glb` scene fixtures using `@use-gpu/at3d`'s
 * own `buildGlb()` and `createAt3dBundle()`.
 *
 * Usage:
 *   ./node_modules/.bin/tsx packages/at3d/scripts/generate-scene-fixtures.ts [outDir]
 *
 * Defaults to writing into `/home/rektide/r/scene/{black-tri,tri}`.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { encodeAnimatedGlb, makeAxisSpinKeyframes } from "../src/animation";
import type { ReversibleAnimationClip } from "../src/animation";
import { buildGlb } from "../src/glb";
import type { CapturedMaterial, CapturedMesh } from "../src/glb";
import { createAt3dBundle } from "../src/scene";

type Vec3 = [number, number, number];

/**
 * Build a flat-shaded extruded equilateral triangle prism centered at the origin,
 * standing upright in the XY plane with thickness along Z.
 */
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

  // Equilateral triangle centered around its bounding-box midpoint in Y
  const yTop = h / 2;
  const yBot = -h / 2;
  const xHalf = s / 2;

  // Front face (CCW facing +Z)
  const fTop: Vec3 = [0, yTop, zFront];
  const fLeft: Vec3 = [-xHalf, yBot, zFront];
  const fRight: Vec3 = [xHalf, yBot, zFront];

  // Back face
  const bTop: Vec3 = [0, yTop, zBack];
  const bLeft: Vec3 = [-xHalf, yBot, zBack];
  const bRight: Vec3 = [xHalf, yBot, zBack];

  // 8 CCW outward triangles: front (1), back (1), 3 rectangular sides (2 tris each)
  const tris: [Vec3, Vec3, Vec3][] = [
    // Front (+Z)
    [fLeft, fRight, fTop],
    // Back (-Z)
    [bRight, bLeft, bTop],
    // Bottom edge (-Y)
    [bLeft, bRight, fRight],
    [bLeft, fRight, fLeft],
    // Right edge (+X, +Y)
    [fRight, bRight, bTop],
    [fRight, bTop, fTop],
    // Left edge (-X, +Y)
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
    primitives: [
      {
        positions,
        normals,
        uvs,
        material,
      },
    ],
  };
}

/** Literal single-triangle pure-black minimal GLB baseline (3 vertices, 1 triangle). */
function makeFlatBlackTriangleMesh(): CapturedMesh {
  const s = 1.4;
  const h = (Math.sqrt(3) / 2) * s;
  return {
    name: "FlatBlackTriangle",
    primitives: [
      {
        positions: new Float32Array([-s / 2, -h / 2, 0, s / 2, -h / 2, 0, 0, h / 2, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        material: {
          name: "MatteBlack",
          baseColorFactor: [0, 0, 0, 1],
          metallicFactor: 0,
          roughnessFactor: 1,
          doubleSided: true,
        },
      },
    ],
  };
}

async function generateBlackTri(outRoot: string): Promise<void> {
  const dir = path.join(outRoot, "black-tri");
  await mkdir(dir, { recursive: true });

  const timestamp = "2026-12-11T05:00:00Z";

  // 1. Glossy obsidian beveled triangle (unmistakably black, catches rim light)
  const obsidianBuilt = await buildGlb(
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
    {
      name: "BlackTriangle",
      optimize: { dedup: true, prune: true },
    },
  );

  // 2. Literal 1-triangle flat black minimal baseline
  const flatBuilt = await buildGlb([makeFlatBlackTriangleMesh()], {
    name: "FlatBlackTriangle",
    optimize: { dedup: true, prune: true },
  });

  const bundle = await createAt3dBundle({
    did: "did:plc:local",
    sceneRkey: "black-tri",
    name: "The Infamous Black Triangle",
    description:
      "Minimal at3d milestone artifact: one obsidian triangle GLB referenced by an app.at3d.scene with subtle rim lighting.",
    timestamp,
    license: "cc0",
    tags: ["black-triangle", "milestone", "fixture", "usegpu"],
    models: [
      {
        rkey: "black-triangle",
        name: "Black Triangle",
        description: "Thin obsidian triangle prism built via @use-gpu/at3d + glTF-Transform.",
        glb: obsidianBuilt.glb,
        metadata: obsidianBuilt.metadata,
        license: "cc0",
        tags: ["triangle", "obsidian"],
        transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      },
    ],
    lights: [
      { lightType: "ambient", color: "#1a2030", intensity: 0.25 },
      {
        lightType: "directional",
        color: "#dde8ff",
        intensity: 1.4,
        transform: { position: [3, 4, 3] },
      },
      {
        lightType: "point",
        color: "#ffd280",
        intensity: 16,
        transform: { position: [-2.2, 1.4, 1.8] },
      },
    ],
    spawnPoint: { position: [0, 0, 3.2] },
    bounds: obsidianBuilt.bounds,
  });

  const modelUri = Object.keys(bundle.models)[0];
  const modelRecord = bundle.models[modelUri];

  // 3. Animated awakening triangle: dull black -> glossy obsidian -> glowing gold + slow Y-spin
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

  const awakeningBuilt = await encodeAnimatedGlb(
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

  await writeFile(path.join(dir, "triangle.glb"), obsidianBuilt.glb);
  await writeFile(path.join(dir, "flat-black-triangle.glb"), flatBuilt.glb);
  await writeFile(path.join(dir, "awakening.glb"), awakeningBuilt.glb);
  await writeFile(path.join(dir, "model.json"), JSON.stringify(modelRecord, null, 2) + "\n");
  await writeFile(path.join(dir, "scene.json"), JSON.stringify(bundle.scene, null, 2) + "\n");

  const readme = `# Black Triangle (\`app.at3d.*\` baseline fixture)

The infamous "black triangle" — our minimal on-disk \`app.at3d.model\` + \`app.at3d.scene\` test artifact for building viewer load strategies and ATProto publish tooling.

## Files

| File | Purpose | Size |
| --- | --- | --- |
| \`triangle.glb\` | Thin obsidian triangle prism (8 flat-shaded faces, metallic \`0.65\`, roughness \`0.16\` so rim light catches its facets) | ${obsidianBuilt.glb.byteLength} bytes |
| \`flat-black-triangle.glb\` | Literal 1-triangle matte \`#000000\` byte-minimal GLB baseline | ${flatBuilt.glb.byteLength} bytes |
| \`awakening.glb\` | Reversible animated GLB: Y-axis spin + dull black → glossy obsidian → glowing gold via \`KHR_animation_pointer\` | ${awakeningBuilt.glb.byteLength} bytes |
| \`model.json\` | \`app.at3d.model\` record for \`triangle.glb\` (\`${modelUri}\`) | — |
| \`scene.json\` | \`app.at3d.scene\` placing \`triangle.glb\` with ambient + directional + grazing rim point light | — |

Generated deterministically by \`~/src/usegpu-at3d/packages/at3d/scripts/generate-scene-fixtures.ts\`.
`;
  await writeFile(path.join(dir, "README.md"), readme);

  console.log(
    `Generated black-tri: triangle.glb (${obsidianBuilt.glb.byteLength} B), flat-black-triangle.glb (${flatBuilt.glb.byteLength} B), awakening.glb (${awakeningBuilt.glb.byteLength} B)`,
  );
}

async function generateTriforce(outRoot: string): Promise<void> {
  const dir = path.join(outRoot, "tri");
  await mkdir(dir, { recursive: true });

  const timestamp = "2026-12-11T05:00:00Z";
  const pieceSide = 1.0;
  const pieceHeight = (Math.sqrt(3) / 2) * pieceSide;

  const pieceBuilt = await buildGlb(
    [
      makeTrianglePrismMesh({
        name: "TriforcePiece",
        sideLength: pieceSide,
        depth: 0.22,
        material: {
          name: "TriforceGold",
          baseColorFactor: [0.96, 0.77, 0.22, 1.0],
          metallicFactor: 0.92,
          roughnessFactor: 0.18,
          emissiveFactor: [0.14, 0.09, 0.01],
        },
      }),
    ],
    {
      name: "TriforcePiece",
      optimize: { dedup: true, prune: true },
    },
  );

  // Build base bundle with 1 model, then place that SAME modelRef 3 times
  // (Power top, Wisdom bottom-left, Courage bottom-right) to test shared modelRef reuse!
  const baseBundle = await createAt3dBundle({
    did: "did:plc:local",
    sceneRkey: "triforce",
    name: "Triforce",
    description:
      "One golden triangle GLB model placed three times via shared modelRef (Power, Wisdom, Courage), surrounded by warm forest lighting.",
    timestamp,
    license: "cc0",
    tags: ["triforce", "shared-model", "fixture", "usegpu"],
    models: [
      {
        rkey: "triforce-piece",
        name: "Triforce Piece",
        description: "Single extruded golden equilateral triangle prism.",
        glb: pieceBuilt.glb,
        metadata: pieceBuilt.metadata,
        license: "cc0",
        tags: ["triangle", "gold", "triforce"],
        objectName: "Power",
        transform: {
          position: [0, Number((pieceHeight / 2).toFixed(6)), 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
        },
      },
    ],
    lights: [
      { lightType: "ambient", color: "#263322", intensity: 0.35 },
      {
        lightType: "directional",
        color: "#fff2c2",
        intensity: 1.8,
        transform: { position: [4, 7, 5] },
      },
      {
        lightType: "point",
        color: "#ffcf56",
        intensity: 28,
        transform: { position: [0, 0.3, 2.2] },
      },
      {
        lightType: "point",
        color: "#5ec98f",
        intensity: 12,
        transform: { position: [-3.2, -0.8, -1.8] },
      },
    ],
    spawnPoint: { position: [0, 0.15, 4.4] },
    bounds: {
      min: [-pieceSide, -pieceHeight, -0.2],
      max: [pieceSide, pieceHeight, 0.2],
    },
  });

  const modelUri = Object.keys(baseBundle.models)[0];
  const modelRecord = baseBundle.models[modelUri];

  // Add Wisdom (bottom-left) and Courage (bottom-right) sharing the exact same modelRef
  const sceneRecord = {
    ...baseBundle.scene,
    objects: [
      ...(baseBundle.scene.objects ?? []),
      {
        name: "Wisdom",
        modelRef: modelUri,
        transform: {
          position: [-pieceSide / 2, Number((-pieceHeight / 2).toFixed(6)), 0] as Vec3,
          rotation: [0, 0, 0] as Vec3,
          scale: [1, 1, 1] as Vec3,
        },
      },
      {
        name: "Courage",
        modelRef: modelUri,
        transform: {
          position: [pieceSide / 2, Number((-pieceHeight / 2).toFixed(6)), 0] as Vec3,
          rotation: [0, 0, 0] as Vec3,
          scale: [1, 1, 1] as Vec3,
        },
      },
    ],
  };

  // Animated 3-node Triforce GLB: individual Y-axis 360° spins + breathing together/apart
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
      // Power (top): spins +Y, drifts upward then returns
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
      // Wisdom (bottom-left): spins -Y, drifts down-left then returns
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
      // Courage (bottom-right): spins +Y, drifts down-right then returns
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

  const animatedBuilt = await encodeAnimatedGlb(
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

  await writeFile(path.join(dir, "triforce-piece.glb"), pieceBuilt.glb);
  await writeFile(path.join(dir, "triforce-animated.glb"), animatedBuilt.glb);
  await writeFile(path.join(dir, "model.json"), JSON.stringify(modelRecord, null, 2) + "\n");
  await writeFile(path.join(dir, "scene.json"), JSON.stringify(sceneRecord, null, 2) + "\n");

  const readme = `# Triforce (\`app.at3d.*\` shared-model & animation playground)

Experiments built around a single golden triangle model (\`triforce-piece.glb\`) placed three times via shared \`modelRef\` (\`Power\`, \`Wisdom\`, \`Courage\`), plus a reversible animated GLB prototype (\`triforce-animated.glb\`).

## Files

| File | Purpose | Size |
| --- | --- | --- |
| \`triforce-piece.glb\` | Single extruded metallic-gold equilateral triangle (\`${modelUri}\`) | ${pieceBuilt.glb.byteLength} bytes |
| \`triforce-animated.glb\` | 3-node animated GLB (\`Power\`, \`Wisdom\`, \`Courage\`) with individual Y-axis 360° spin + breathing together/apart + golden emissive pulse (\`KHR_animation_pointer\`) | ${animatedBuilt.glb.byteLength} bytes |
| \`model.json\` | \`app.at3d.model\` record for \`triforce-piece.glb\` | — |
| \`scene.json\` | \`app.at3d.scene\` placing **3 objects sharing one \`modelRef\`** + warm gold/forest lighting | — |

## Experiment roadmap

1. **Shared \`modelRef\` loading:** Deduplicate 3 scene objects pointing at 1 \`.glb\` blob.
2. **Reversible Use.GPU \`<Animate>\` ↔ glTF \`animations[]\`:**
   - Each piece spinning independently on its vertical (Y) axis (split quaternion SLERP keyframes).
   - Pieces breathing together into the unified Triforce and drifting apart (\`translation\`).
   - Orbiting golden point light around the trio.
3. **Material awakening (\`KHR_animation_pointer\`):** Transitioning from empty dull black → glossy obsidian → glowing gold (\`baseColorFactor\`, \`roughnessFactor\`, \`metallicFactor\`, \`emissiveFactor\`).
4. **Future glade scene:** Golden forest clearing with light shafts streaking through.

Generated deterministically by \`~/src/usegpu-at3d/packages/at3d/scripts/generate-scene-fixtures.ts\`.
`;
  await writeFile(path.join(dir, "README.md"), readme);

  console.log(
    `Generated tri: triforce-piece.glb (${pieceBuilt.glb.byteLength} B), triforce-animated.glb (${animatedBuilt.glb.byteLength} B), 3x shared modelRef in scene.json`,
  );
}

async function main() {
  const outRoot = process.argv[2] ?? "/home/rektide/r/scene";
  await generateBlackTri(outRoot);
  await generateTriforce(outRoot);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
