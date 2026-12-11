import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { At3dBundle, NormalizedScene } from '@use-gpu/at3d';

import React, { useAwait, useCallback, useState } from '@use-gpu/live';
import { vec3 } from 'gl-matrix';

import {
  Environment,
  LinearRGB,
  LoadingSpinner,
  OrbitCamera,
  Pass,
} from '@use-gpu/workbench';
import {
  Cursor,
  OrbitControls,
} from '@use-gpu/interact';
import {
  At3dScene,
  buildGlb,
  createAt3dBundle,
} from '@use-gpu/at3d';

import { InfoBox } from '../../ui/info-box';

function makeFacetedPrismMesh() {
  const top: [number, number, number] = [0, 1.15, 0];
  const bottom: [number, number, number] = [0, -0.55, 0];
  const ring: [number, number, number][] = [
    [0, 0.25, 0.62],
    [0.62, 0.25, 0],
    [0, 0.25, -0.62],
    [-0.62, 0.25, 0],
  ];

  // 8 CCW outward faces (4 upper, 4 lower)
  const faces: [[number, number, number], [number, number, number], [number, number, number]][] = [];
  for (let i = 0; i < 4; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % 4];
    faces.push([a, b, top]);
    faces.push([b, a, bottom]);
  }

  const positions = new Float32Array(faces.length * 9);
  const normals = new Float32Array(faces.length * 9);

  for (let f = 0; f < faces.length; f++) {
    const [p0, p1, p2] = faces[f];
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

    const base = f * 9;
    const tri = [p0, p1, p2];
    for (let v = 0; v < 3; v++) {
      positions[base + v * 3] = tri[v][0];
      positions[base + v * 3 + 1] = tri[v][1];
      positions[base + v * 3 + 2] = tri[v][2];
      normals[base + v * 3] = nx / len;
      normals[base + v * 3 + 1] = ny / len;
      normals[base + v * 3 + 2] = nz / len;
    }
  }

  return {
    name: 'GoldenPrism',
    primitives: [
      {
        positions,
        normals,
        material: {
          name: 'Gold',
          baseColorFactor: [1.0, 0.82, 0.24, 1.0] as [number, number, number, number],
          metallicFactor: 0.92,
          roughnessFactor: 0.22,
        },
      },
    ],
  };
}

async function buildGalleryBundle(): Promise<At3dBundle> {
  const built = await buildGlb([makeFacetedPrismMesh()], {
    name: 'GoldenPrismSculpture',
  });

  return createAt3dBundle({
    did: 'did:plc:usegpu',
    sceneRkey: 'at3d-gallery',
    name: 'AT3D Local Gallery',
    description: 'In-memory app.at3d.scene with baked GLB sculpture and all 7 inline primitives',
    models: [
      {
        rkey: 'golden-prism',
        name: 'Golden Prism Sculpture',
        glb: built.glb,
        metadata: built.metadata,
        transform: {
          position: [0, 1.65, 0],
          rotation: [0, Math.PI / 6, 0],
          scale: [1, 1, 1],
        },
        license: 'cc0',
      },
    ],
    primitives: [
      {
        name: 'Gallery Floor',
        shape: 'plane',
        color: '#2c313c',
        roughness: 0.85,
        metalness: 0.05,
        transform: {
          position: [0, 0, 0],
          rotation: [-Math.PI / 2, 0, 0],
          scale: [12, 12, 1],
        },
      },
      {
        name: 'Plinth Base',
        shape: 'box',
        color: '#3f4654',
        roughness: 0.6,
        metalness: 0.15,
        transform: {
          position: [0, 0.12, 0],
          scale: [1.7, 0.24, 1.7],
        },
      },
      {
        name: 'Plinth Column',
        shape: 'cylinder',
        color: '#d8dce6',
        roughness: 0.45,
        metalness: 0.1,
        transform: {
          position: [0, 0.65, 0],
          scale: [1.1, 0.82, 1.1],
        },
      },
      {
        name: 'Halo Torus',
        shape: 'torus',
        color: '#4ea8de',
        roughness: 0.25,
        metalness: 0.75,
        transform: {
          position: [0, 1.9, 0],
          rotation: [Math.PI / 3, Math.PI / 5, 0],
          scale: [1.85, 1.85, 1.85],
        },
      },
      {
        name: 'Accent Sphere',
        shape: 'sphere',
        color: '#ff6b6b',
        roughness: 0.2,
        metalness: 0.85,
        transform: {
          position: [-2.1, 1.05, -0.6],
          scale: [0.7, 0.7, 0.7],
        },
      },
      {
        name: 'Accent Capsule',
        shape: 'capsule',
        color: '#52b788',
        roughness: 0.35,
        metalness: 0.4,
        transform: {
          position: [2.0, 0.72, -0.4],
          rotation: [0, 0, -Math.PI / 10],
          scale: [0.65, 1.25, 0.65],
        },
      },
      {
        name: 'Accent Cone',
        shape: 'cone',
        color: '#e9c46a',
        roughness: 0.3,
        metalness: 0.6,
        transform: {
          position: [1.6, 0.45, 1.4],
          scale: [0.65, 0.9, 0.65],
        },
      },
    ],
    lights: [
      {
        lightType: 'ambient',
        color: '#dce6ff',
        intensity: 0.25,
      },
      {
        lightType: 'directional',
        color: '#fff6e5',
        intensity: 1.6,
        transform: { position: [6, 10, 6] },
      },
      {
        lightType: 'point',
        color: '#6ec1ff',
        intensity: 24,
        transform: { position: [-3.5, 3.2, 2.5] },
      },
      {
        lightType: 'point',
        color: '#ffaa70',
        intensity: 18,
        transform: { position: [3.2, 2.6, -2.5] },
      },
    ],
    spawnPoint: { position: [0, 1.8, 5.5] },
  });
}

export const SceneAt3dPage: LC = () => {
  const [bundle] = useAwait(() => buildGalleryBundle(), []);
  const [normalized, setNormalized] = useState<NormalizedScene | null>(null);

  const handleNormalized = useCallback((scene: NormalizedScene) => {
    setNormalized(scene);
  }, []);

  const summary = normalized
    ? `${normalized.name} — ${normalized.entities.length} entities, ${normalized.lights.length} lights, ${normalized.issues.length} issue(s)`
    : 'Building in-memory At3dBundle (GLB + inline primitives)...';

  return (<>
    <InfoBox>&lt;At3dScene&gt; — {summary}</InfoBox>
    <LinearRGB tonemap="aces">
      <Cursor cursor="move" />
      <Camera>
        <Pass lights>
          <Environment preset="park" gain={0.65}>
            {bundle ? (
              <At3dScene
                bundle={bundle}
                onNormalized={handleNormalized}
                fallback={<LoadingSpinner />}
              />
            ) : (
              <LoadingSpinner />
            )}
          </Environment>
        </Pass>
      </Camera>
    </LinearRGB>
  </>);
};

const CAMERA_TARGET: [number, number, number] = [0, 1.1, 0];

const Camera = ({ children }: PropsWithChildren<object>) => (
  <OrbitControls
    radius={6}
    bearing={0.45}
    pitch={0.35}
    target={CAMERA_TARGET}
    render={(radius: number, bearing: number, pitch: number, target: vec3) => (
      <OrbitCamera
        radius={radius}
        bearing={bearing}
        pitch={pitch}
        target={target}
      >
        {children}
      </OrbitCamera>
    )}
  />
);
