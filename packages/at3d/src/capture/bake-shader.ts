/**
 * WGSL `@compute` baking shaders for capturing fixed geometry and Tier-1
 * surface materials from any live `use.gpu` `VirtualDraw`.
 *
 * All three kernels pack captured vertex attributes into a SINGLE
 * `var<storage, read_write> outData: array<vec4<f32>>` buffer so we only consume
 * 1 storage buffer slot (staying well within WebGPU's 8-buffer per-stage limit
 * even when the source draw binds multiple vertex/instance storage buffers).
 */

import { makeShaderBindings } from '@use-gpu/core';
import type { ParsedBundle, ShaderModule } from '@use-gpu/shader';
import {
  bindBundle,
  bindEntryPoint,
  bindingsToModules,
  bundleToAttributes,
  getBundleEntry,
  loadModule,
} from '@use-gpu/shader/wgsl';

import typesModule from '@use-gpu/wgsl/use/types.wgsl';
import viewModule from '@use-gpu/wgsl/use/view.wgsl';

import type { BakeCaptureMode } from './assemble';

const SHADED_SURFACE_WGSL = /* wgsl */ `
use '@use-gpu/wgsl/use/types'::{ ShadedVertex, SurfaceFragment };

@link fn getTotalCount() -> u32 {};
@link fn getVertexCount() -> u32 {};
@link fn getVertex(v: u32, i: u32) -> ShadedVertex {};
@link fn getSurface(
  color: vec4<f32>,
  uv: vec4<f32>,
  st: vec4<f32>,
  normal: vec4<f32>,
  tangent: vec4<f32>,
  position: vec4<f32>,
  coord: vec4<f32>,
) -> SurfaceFragment {};

@link var<storage, read_write> outData: array<vec4<f32>>;

@compute @workgroup_size(64)
@export fn main(
  @builtin(global_invocation_id) globalId: vec3<u32>,
) {
  let idx = globalId.x;
  let total = getTotalCount();
  if (idx >= total) { return; }

  let vc = max(1u, getVertexCount());
  let vertexIndex = idx % vc;
  let instanceIndex = idx / vc;

  let v = getVertex(vertexIndex, instanceIndex);
  let s = getSurface(
    v.color,
    v.uv,
    v.st,
    v.normal,
    v.tangent,
    v.world,
    vec4<f32>(0.0, 0.0, 0.0, 1.0),
  );

  let base = idx * 8u;
  outData[base + 0u] = v.world;
  outData[base + 1u] = v.normal;
  outData[base + 2u] = v.tangent;
  outData[base + 3u] = v.uv;
  outData[base + 4u] = v.scissor;
  outData[base + 5u] = s.albedo;
  outData[base + 6u] = s.emissive;
  outData[base + 7u] = s.material;
}
`;

const SHADED_VERTEX_WGSL = /* wgsl */ `
use '@use-gpu/wgsl/use/types'::{ ShadedVertex };

@link fn getTotalCount() -> u32 {};
@link fn getVertexCount() -> u32 {};
@link fn getVertex(v: u32, i: u32) -> ShadedVertex {};

@link var<storage, read_write> outData: array<vec4<f32>>;

@compute @workgroup_size(64)
@export fn main(
  @builtin(global_invocation_id) globalId: vec3<u32>,
) {
  let idx = globalId.x;
  let total = getTotalCount();
  if (idx >= total) { return; }

  let vc = max(1u, getVertexCount());
  let vertexIndex = idx % vc;
  let instanceIndex = idx / vc;

  let v = getVertex(vertexIndex, instanceIndex);

  let base = idx * 6u;
  outData[base + 0u] = v.world;
  outData[base + 1u] = v.normal;
  outData[base + 2u] = v.tangent;
  outData[base + 3u] = v.uv;
  outData[base + 4u] = v.color;
  outData[base + 5u] = v.scissor;
}
`;

const SOLID_VERTEX_WGSL = /* wgsl */ `
use '@use-gpu/wgsl/use/types'::{ SolidVertex };
use '@use-gpu/wgsl/use/view'::{ clipToWorld };

@link fn getTotalCount() -> u32 {};
@link fn getVertexCount() -> u32 {};
@link fn getVertex(v: u32, i: u32) -> SolidVertex {};

@link var<storage, read_write> outData: array<vec4<f32>>;

@compute @workgroup_size(64)
@export fn main(
  @builtin(global_invocation_id) globalId: vec3<u32>,
) {
  let idx = globalId.x;
  let total = getTotalCount();
  if (idx >= total) { return; }

  let vc = max(1u, getVertexCount());
  let vertexIndex = idx % vc;
  let instanceIndex = idx / vc;

  let v = getVertex(vertexIndex, instanceIndex);
  let w = clipToWorld(v.position);
  let hasW = abs(w.w) > 1e-6;
  let worldPos = select(
    vec4<f32>(0.0, 0.0, 0.0, 0.0),
    vec4<f32>(w.xyz / w.w, 1.0),
    hasW,
  );

  let base = idx * 4u;
  outData[base + 0u] = worldPos;
  outData[base + 1u] = v.uv;
  outData[base + 2u] = v.color;
  outData[base + 3u] = v.scissor;
}
`;

function makeBakeBundle(
  code: string,
  name: string,
  libs: Record<string, ParsedBundle>,
): ParsedBundle {
  const mod = loadModule(code, name, 'main');
  return {
    module: bindEntryPoint(mod, 'main'),
    libs,
  };
}

let cachedShadedSurface: ParsedBundle | null = null;
let cachedShadedVertex: ParsedBundle | null = null;
let cachedSolidVertex: ParsedBundle | null = null;

/** Compute shader that evaluates both `getVertex -> ShadedVertex` and `getSurface -> SurfaceFragment`. */
export function getBakeShadedSurfaceShader(): ParsedBundle {
  if (!cachedShadedSurface) {
    cachedShadedSurface = makeBakeBundle(SHADED_SURFACE_WGSL, 'at3d/bake-shaded-surface', {
      '@use-gpu/wgsl/use/types': typesModule,
    });
  }
  return cachedShadedSurface;
}

/** Compute shader that evaluates `getVertex -> ShadedVertex` only (fallback when surface uses fragment-only textureSample). */
export function getBakeShadedVertexShader(): ParsedBundle {
  if (!cachedShadedVertex) {
    cachedShadedVertex = makeBakeBundle(SHADED_VERTEX_WGSL, 'at3d/bake-shaded-vertex', {
      '@use-gpu/wgsl/use/types': typesModule,
    });
  }
  return cachedShadedVertex;
}

/** Compute shader that evaluates `getVertex -> SolidVertex` and recovers world coords via `clipToWorld`. */
export function getBakeSolidVertexShader(): ParsedBundle {
  if (!cachedSolidVertex) {
    cachedSolidVertex = makeBakeBundle(SOLID_VERTEX_WGSL, 'at3d/bake-solid-vertex', {
      '@use-gpu/wgsl/use/types': typesModule,
      '@use-gpu/wgsl/use/view': viewModule,
    });
  }
  return cachedSolidVertex;
}

/**
 * Fragment-stage-only WGSL builtins that cannot be invoked inside a `@compute`
 * shader (implicit derivative texture sampling & screen-space derivatives).
 */
const FRAGMENT_ONLY_WGSL_RE =
  /\b(?:textureSample|textureSampleBias|textureSampleCompare|dpdx|dpdy|dpdxCoarse|dpdyCoarse|dpdxFine|dpdyFine|fwidth|fwidthCoarse|fwidthFine)\s*\(/;

/**
 * Inspect a `links.getSurface` shader module graph to determine whether it can
 * be safely invoked from a `@compute` bake shader.
 *
 * Walks `links`, `libs`, and virtual `bindings` without mutating or requiring
 * WebGPU globals: returns `false` if any binding references a texture or if any
 * reachable WGSL module calls fragment-only builtins (`textureSample`, `dpdx`,
 * `dpdy`, `fwidth`, etc.).
 */
export function isComputeSafeSurface(
  surface: ShaderModule | null | undefined,
): boolean {
  if (!surface) return false;

  const visited = new Set<unknown>();
  const stack: unknown[] = [surface];

  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object' || visited.has(node)) continue;
    visited.add(node);

    const obj = node as Record<string, any>;

    // Texture bindings (virtual DataBinding / TextureSource)
    if (obj.texture != null) return false;

    // Virtual module data bindings array
    if (Array.isArray(obj.bindings)) {
      for (const b of obj.bindings) {
        if (b && typeof b === 'object') {
          if (b.texture != null) return false;
          stack.push(b);
        }
      }
    }

    // Check WGSL code on ParsedModule / nested `module`
    if (typeof obj.code === 'string' && FRAGMENT_ONLY_WGSL_RE.test(obj.code)) {
      return false;
    }
    if (obj.module && typeof obj.module === 'object') {
      stack.push(obj.module);
    }

    // Recurse into linked child modules & libraries
    if (obj.links && typeof obj.links === 'object') {
      for (const child of Object.values(obj.links)) {
        if (child) stack.push(child);
      }
    }
    if (obj.libs && typeof obj.libs === 'object') {
      for (const lib of Object.values(obj.libs)) {
        if (lib) stack.push(lib);
      }
    }
    if (obj.virtual && typeof obj.virtual === 'object') {
      stack.push(obj.virtual);
    }
  }

  return true;
}

/**
 * Inspect `links.getVertex` return type to decide whether the vertex shader
 * outputs `ShadedVertex` (has `world`, `normal`, `tangent`) or `SolidVertex`.
 */
export function getVertexReturnKind(
  getVertex: ShaderModule | null | undefined,
): 'shaded' | 'solid' | 'unknown' {
  if (!getVertex) return 'unknown';
  try {
    const bundle = getVertex as ParsedBundle;
    const mod = (bundle as any).module ?? bundle;
    const entry = getBundleEntry(bundle);
    const exportsList = mod?.table?.exports as Array<any> | undefined;
    const sym = exportsList?.find((e) => e?.func?.name === entry || e?.symbol === entry);
    const retType = sym?.func?.type;
    const typeName = typeof retType === 'string' ? retType : retType?.name;

    if (typeName === 'ShadedVertex') return 'shaded';
    if (typeName === 'SolidVertex') return 'solid';

    // Handle wrapper bundles (e.g. `instanced.wgsl` forwarding `getVertex` with `@infer type T`)
    const linkedVertex = (bundle as any).links?.getVertex ?? (bundle as any).links?.getElement;
    if (linkedVertex && linkedVertex !== getVertex) {
      return getVertexReturnKind(linkedVertex);
    }

    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Choose the optimal bake capture mode for a `VirtualDraw`, along with an
 * optional diagnostic reason if we fell back from `shaded-surface`.
 */
export function selectBakeMode(
  links: { getVertex?: ShaderModule | null; getSurface?: ShaderModule | null },
  renderer: string | undefined,
): { mode: BakeCaptureMode | null; fallbackReason?: string } {
  const vertexKind = getVertexReturnKind(links.getVertex);

  if (vertexKind === 'shaded') {
    if (renderer === 'shaded' && links.getSurface) {
      if (isComputeSafeSurface(links.getSurface)) {
        return { mode: 'shaded-surface' };
      }
      return {
        mode: 'shaded-vertex',
        fallbackReason:
          'Surface shader uses textureSample or fragment-only derivatives; captured vertex geometry/colors without textured surface evaluation.',
      };
    }
    return { mode: 'shaded-vertex' };
  }

  if (vertexKind === 'solid') {
    return { mode: 'solid' };
  }

  return { mode: null };
}

/** Bind positional shader values using the same pipeline as `@use-gpu/workbench` `getShader`. */
function bindShaderPositional(
  shader: ParsedBundle,
  values: any[],
  defines?: Record<string, any>,
): ParsedBundle {
  const attributes = bundleToAttributes(shader);
  const bindings = makeShaderBindings<ShaderModule>(attributes, values) as any;
  const links = bindingsToModules(bindings);
  return bindBundle(shader, links, defines) as ParsedBundle;
}

/**
 * Bind `getVertex` (and optionally `getSurface`), counts, and the single packed
 * `outData` storage source into the appropriate `@compute` bake kernel.
 */
export function bindBakeShader(params: {
  mode: BakeCaptureMode;
  totalCount: any;
  vertexCount: any;
  getVertex: ShaderModule;
  getSurface?: ShaderModule | null;
  outData: any;
  defines?: Record<string, any>;
}): ParsedBundle {
  const { mode, totalCount, vertexCount, getVertex, getSurface, outData, defines } = params;

  if (mode === 'shaded-surface') {
    if (!getSurface) {
      throw new Error('bindBakeShader("shaded-surface") requires getSurface');
    }
    return bindShaderPositional(
      getBakeShadedSurfaceShader(),
      [totalCount, vertexCount, getVertex, getSurface, outData],
      defines,
    );
  }

  if (mode === 'shaded-vertex') {
    return bindShaderPositional(
      getBakeShadedVertexShader(),
      [totalCount, vertexCount, getVertex, outData],
      defines,
    );
  }

  return bindShaderPositional(
    getBakeSolidVertexShader(),
    [totalCount, vertexCount, getVertex, outData],
    defines,
  );
}
