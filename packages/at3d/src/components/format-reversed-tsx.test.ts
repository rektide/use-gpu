/// <reference types="@webgpu/types" />
import { describe, expect, it } from 'vitest';

import { encodeAnimatedGlb, makeAxisSpinKeyframes } from '../animation';
import { buildGlb } from '../glb';
import { extractAnimatedGlbScene } from './animated-glb-extract';
import { formatReversedUseGpuTsx } from './format-reversed-tsx';

const TRI_POSITIONS = new Float32Array([
  -0.5, -0.4, 0,
   0.5, -0.4, 0,
   0.0,  0.5, 0,
]);

const TRI_NORMALS = new Float32Array([
  0, 0, 1,
  0, 0, 1,
  0, 0, 1,
]);

describe('formatReversedUseGpuTsx', () => {
  it('prints canonical <Animate> wrapping <Node> and <PBRMaterial> for animated GLBs', async () => {
    const built = await encodeAnimatedGlb(
      [
        {
          name: 'BlackTriangle',
          primitives: [
            {
              positions: TRI_POSITIONS,
              normals: TRI_NORMALS,
              material: {
                name: 'AwakeningSurface',
                baseColorFactor: [0.02, 0.02, 0.02, 1],
                metallicFactor: 0,
                roughnessFactor: 0.96,
              },
            },
          ],
        },
      ],
      [
        {
          name: 'Awakening',
          loop: true,
          mirror: true,
          nodeTracks: [
            {
              targetNodeName: 'BlackTriangle',
              prop: 'quaternion',
              ease: 'linear',
              keyframes: makeAxisSpinKeyframes([0, 1, 0], 6, 1, 4),
            },
          ],
          materialTracks: [
            {
              targetMaterialName: 'AwakeningSurface',
              prop: 'albedo',
              ease: 'cosine',
              keyframes: [
                { time: 0, value: [0.02, 0.02, 0.02, 1] },
                { time: 6, value: [0.96, 0.77, 0.22, 1] },
              ],
            },
            {
              targetMaterialName: 'AwakeningSurface',
              prop: 'roughness',
              ease: 'cosine',
              keyframes: [
                { time: 0, value: 0.96 },
                { time: 6, value: 0.18 },
              ],
            },
          ],
        },
      ],
      { name: 'AwakeningScene' },
    );

    const extracted = await extractAnimatedGlbScene(built.glb);
    const jsx = formatReversedUseGpuTsx(extracted);

    expect(jsx).toContain('// Reversed from GLB scene "AwakeningScene" · clip "Awakening" (6s)');
    expect(jsx).toContain('<Scene inherit>');
    expect(jsx).toContain('<Animate loop mirror ease="linear" duration={6}');
    expect(jsx).toContain("types={{ quaternion: 'quat' }}");
    expect(jsx).toContain('<Node> {/* node: BlackTriangle */}');
    expect(jsx).toContain('<Animate loop mirror ease="cosine" duration={6}');
    expect(jsx).toContain("types={{ albedo: 'number', roughness: 'number' }}");
    expect(jsx).toContain('<PBRMaterial // material: AwakeningSurface');
    expect(jsx).toContain('<GeometryData count={3} attributes={{ positions, normals }}');
    expect(jsx).toContain('</PBRMaterial>');
    expect(jsx).toContain('</Animate>');
    expect(jsx).toContain('</Scene>');
  });

  it('prints clean static <Scene>/<Node>/<PBRMaterial> without <Animate> when clip list is empty', async () => {
    const built = await buildGlb(
      [
        {
          name: 'StaticTri',
          translation: [1, 2, 3],
          primitives: [
            {
              positions: TRI_POSITIONS,
              normals: TRI_NORMALS,
              material: {
                name: 'Obsidian',
                baseColorFactor: [0.03, 0.03, 0.045, 1],
                metallicFactor: 0.65,
                roughnessFactor: 0.16,
              },
            },
          ],
        },
      ],
      { name: 'StaticScene' },
    );

    const extracted = await extractAnimatedGlbScene(built.glb);
    const jsx = formatReversedUseGpuTsx(extracted);

    expect(jsx).toContain('// Reversed from static GLB scene "StaticScene" (0 animation clips)');
    expect(jsx).not.toContain('<Animate');
    expect(jsx).toContain('<Node position={[1, 2, 3]}> {/* node: StaticTri */}');
    expect(jsx).toContain('roughness={0.16}');
    expect(jsx).toContain('metalness={0.65}');
  });
});
