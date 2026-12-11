/**
 * Pretty-prints an `ExtractedAnimatedGlbScene` (the output of parsing a `.glb`
 * with `extractAnimatedGlbScene`) as canonical Use.GPU JSX showing the exact
 * `<Scene>` / `<Animate>` / `<Node>` / `<PBRMaterial>` / `<GeometryData>` tree
 * mounted under the hood by `<At3dAnimatedModel>`.
 */

import type { Keyframe } from '@use-gpu/frame';
import type {
  LoweredClipAnimateProps,
  UseGpuAnimateMaterialProps,
  UseGpuAnimateNodeProps,
} from '../animation';
import type {
  ExtractedAnimatedGlbScene,
  ExtractedGlbNode,
  ExtractedGlbPrimitive,
} from './animated-glb-extract';

export type FormatReversedTsxOptions = {
  /** Clip index to format (defaults to `0` when clips exist, `-1` for static). */
  clipIndex?: number;
  /** Number of decimal digits for floating-point values (default `3`). */
  precision?: number;
};

function fmtNum(n: number, precision: number): string {
  if (Object.is(n, -0) || Math.abs(n) < 1e-9) return '0';
  const rounded = Number(n.toFixed(precision));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function fmtVal(value: number | readonly number[], precision: number): string {
  if (typeof value === 'number') return fmtNum(value, precision);
  return `[${value.map((v) => fmtNum(v, precision)).join(', ')}]`;
}

function isVecEqual(a: readonly number[], b: readonly number[], eps = 1e-5): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i] - b[i]) > eps) return false;
  }
  return true;
}

function fmtKeyframe(kf: Keyframe<number | readonly number[]>, precision: number): string {
  const parts: string[] = [];
  if (kf.time !== undefined) parts.push(`time: ${fmtNum(kf.time, precision)}`);
  parts.push(`value: ${fmtVal(kf.value, precision)}`);
  if (kf.ease !== undefined) parts.push(`ease: '${kf.ease}'`);
  return `{ ${parts.join(', ')} }`;
}

function fmtAnimateOpen(
  anim: UseGpuAnimateNodeProps | UseGpuAnimateMaterialProps,
  indent: string,
  precision: number,
): string[] {
  const lines: string[] = [];
  const flags: string[] = [];
  if (anim.loop) flags.push('loop');
  if (anim.mirror) flags.push('mirror');
  flags.push(`ease="${anim.ease}"`);
  flags.push(`duration={${fmtNum(anim.duration, precision)}}`);

  const typeEntries = Object.entries(anim.types).filter(([, v]) => v != null);
  const trackEntries = Object.entries(anim.tracks).filter(([, kfs]) => kfs && kfs.length > 0);

  lines.push(`${indent}<Animate ${flags.join(' ')}`);
  if (typeEntries.length > 0) {
    const typesStr = typeEntries.map(([k, v]) => `${k}: '${v}'`).join(', ');
    lines.push(`${indent}  types={{ ${typesStr} }}`);
  }
  lines.push(`${indent}  tracks={{`);
  for (const [prop, kfs] of trackEntries) {
    lines.push(`${indent}    ${prop}: [`);
    for (const kf of kfs as Keyframe<number | readonly number[]>[]) {
      lines.push(`${indent}      ${fmtKeyframe(kf, precision)},`);
    }
    lines.push(`${indent}    ],`);
  }
  lines.push(`${indent}  }}`);
  lines.push(`${indent}>`);
  return lines;
}

function formatPrimitive(
  prim: ExtractedGlbPrimitive,
  lowered: LoweredClipAnimateProps | null,
  indent: string,
  precision: number,
): string[] {
  const lines: string[] = [];
  const matAnim =
    prim.materialName && lowered ? lowered.materials[prim.materialName] : undefined;

  const innerIndent = matAnim ? `${indent}  ` : indent;
  const { material, geometry, hasNormals, materialName } = prim;

  if (matAnim) {
    lines.push(...fmtAnimateOpen(matAnim, indent, precision));
  }

  const matComment = materialName ? ` // material: ${materialName}` : '';
  lines.push(`${innerIndent}<PBRMaterial${matComment}`);
  lines.push(`${innerIndent}  albedo={${fmtVal(material.albedo, precision)}}`);
  lines.push(`${innerIndent}  roughness={${fmtNum(material.roughness, precision)}}`);
  lines.push(`${innerIndent}  metalness={${fmtNum(material.metalness, precision)}}`);
  if (!isVecEqual(material.emissive, [0, 0, 0])) {
    lines.push(`${innerIndent}  emissive={${fmtVal(material.emissive, precision)}}`);
  }
  lines.push(`${innerIndent}>`);

  const attrNames = Object.keys(geometry.attributes).join(', ');
  const isTransparent = material.alphaMode === 'BLEND' || material.albedo[3] < 1;
  const side = material.doubleSided || isTransparent ? 'both' : 'front';
  lines.push(
    `${innerIndent}  <GeometryData count={${geometry.count}} attributes={{ ${attrNames} }} render={(mesh) => <Mesh mesh={mesh} shaded${hasNormals ? '' : ' flat'} side="${side}" />} />`,
  );

  lines.push(`${innerIndent}</PBRMaterial>`);

  if (matAnim) {
    lines.push(`${indent}</Animate>`);
  }

  return lines;
}

function formatNode(
  node: ExtractedGlbNode,
  lowered: LoweredClipAnimateProps | null,
  indent: string,
  precision: number,
): string[] {
  const lines: string[] = [];
  const nodeAnim = node.name && lowered ? lowered.nodes[node.name] : undefined;
  const innerIndent = nodeAnim ? `${indent}  ` : indent;

  if (nodeAnim) {
    lines.push(...fmtAnimateOpen(nodeAnim, indent, precision));
  }

  const nodeProps: string[] = [];
  if (!isVecEqual(node.translation, [0, 0, 0])) {
    nodeProps.push(`position={${fmtVal(node.translation, precision)}}`);
  }
  if (!isVecEqual(node.rotation, [0, 0, 0, 1])) {
    nodeProps.push(`quaternion={${fmtVal(node.rotation, precision)}}`);
  }
  if (!isVecEqual(node.scale, [1, 1, 1])) {
    nodeProps.push(`scale={${fmtVal(node.scale, precision)}}`);
  }

  const nameComment = node.name ? ` {/* node: ${node.name} */}` : '';
  const propSuffix = nodeProps.length > 0 ? ` ${nodeProps.join(' ')}` : '';
  lines.push(`${innerIndent}<Node${propSuffix}>${nameComment}`);

  for (const prim of node.meshPrimitives) {
    lines.push(...formatPrimitive(prim, lowered, `${innerIndent}  `, precision));
  }
  for (const child of node.children) {
    lines.push(...formatNode(child, lowered, `${innerIndent}  `, precision));
  }

  lines.push(`${innerIndent}</Node>`);

  if (nodeAnim) {
    lines.push(`${indent}</Animate>`);
  }

  return lines;
}

/**
 * Format a decoded `.glb` (`ExtractedAnimatedGlbScene`) into readable canonical
 * Use.GPU JSX mirroring the exact live fiber tree rendered by `<At3dAnimatedModel>`.
 */
export function formatReversedUseGpuTsx(
  scene: ExtractedAnimatedGlbScene,
  options: FormatReversedTsxOptions = {},
): string {
  const precision = options.precision ?? 3;
  const clipIdx = options.clipIndex ?? 0;
  const lowered =
    clipIdx >= 0 && clipIdx < scene.loweredClips.length
      ? scene.loweredClips[clipIdx] ?? null
      : null;

  const lines: string[] = [];
  if (lowered) {
    lines.push(
      `// Reversed from GLB scene "${scene.name}" · clip "${lowered.name}" (${fmtNum(lowered.duration, precision)}s)`,
    );
  } else {
    lines.push(`// Reversed from static GLB scene "${scene.name}" (0 animation clips)`);
  }

  lines.push('<Scene inherit>');
  for (const node of scene.nodes) {
    lines.push(...formatNode(node, lowered, '  ', precision));
  }
  lines.push('</Scene>');
  return lines.join('\n');
}
