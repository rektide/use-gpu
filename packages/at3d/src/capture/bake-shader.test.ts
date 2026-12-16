import { beforeAll, describe, expect, it } from "vitest";
import { makeShaderBindings } from "@use-gpu/core";
import type { ParsedBundle, ShaderModule } from "@use-gpu/shader";
import {
  bindBundle,
  bindingsToModules,
  bundleToAttributes,
  linkBundle,
  loadModule,
  resolveBindings,
} from "@use-gpu/shader/wgsl";
import { getFaceVertex } from "@use-gpu/wgsl/instance/vertex/face.wgsl";
import { getMaterialSurface } from "@use-gpu/wgsl/instance/surface/material-surface.wgsl";
import { getPBRMaterial } from "@use-gpu/wgsl/material/pbr-material.wgsl";

import {
  bindBakeShader,
  getBakeShadedSurfaceShader,
  getBakeShadedVertexShader,
  getBakeSolidVertexShader,
  getVertexReturnKind,
  isComputeSafeSurface,
  selectBakeMode,
} from "./bake-shader";

class MockGPUBuffer {}

beforeAll(() => {
  if (typeof (globalThis as any).GPUBuffer === "undefined") {
    (globalThis as any).GPUBuffer = MockGPUBuffer;
  }
  if (typeof (globalThis as any).GPUShaderStage === "undefined") {
    (globalThis as any).GPUShaderStage = { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
  }
});

function bindPositional(shader: ShaderModule, values: any[], defines?: Record<string, any>) {
  const attributes = bundleToAttributes(shader);
  const bindings = makeShaderBindings<ShaderModule>(attributes, values) as any;
  return bindBundle(shader, bindingsToModules(bindings), defines);
}

function makeDummyStorage(format: string, length: number, readWrite = false) {
  return {
    buffer: new MockGPUBuffer() as unknown as GPUBuffer,
    format,
    length,
    size: [length],
    version: 1,
    readWrite,
    volatile: readWrite ? 1 : 0,
    addressSpace: "storage",
  };
}

function linkComputeForTest(bundle: ParsedBundle, defines: Record<string, any>): string {
  const fullDefines = {
    "@group(PASS)": "@group(0)",
    "@group(VIRTUAL)": "@group(1)",
    "@group(VOLATILE)": "@group(2)",
    "@group(CUSTOM)": "@group(3)",
    ...defines,
  };
  const resolved = resolveBindings([bundle], fullDefines, false);
  return linkBundle(resolved.modules[0] as ParsedBundle, undefined, fullDefines);
}

describe("capture/bake-shader WGSL linking", () => {
  it("parses all three bake compute shaders and identifies ShadedVertex return kind", () => {
    expect(getBakeShadedSurfaceShader().module.entry).toBe("main");
    expect(getBakeShadedVertexShader().module.entry).toBe("main");
    expect(getBakeSolidVertexShader().module.entry).toBe("main");
    expect(getVertexReturnKind(getFaceVertex)).toBe("shaded");
  });

  it("links bake-shaded-surface cleanly with real getFaceVertex + scalar getPBRMaterial", () => {
    const pbrDefines = {
      HAS_ALBEDO_MAP: false,
      HAS_COLOR_MAP: false,
      HAS_EMISSIVE_MAP: false,
      HAS_OCCLUSION_MAP: false,
      HAS_METALNESS_ROUGHNESS_MAP: false,
    };
    const scalarPBR = bindPositional(
      getPBRMaterial,
      [
        { current: [0.9, 0.4, 0.2, 1] },
        { current: [0, 0, 0] },
        { current: 0.8 },
        { current: 0.25 },
        null,
        null,
        null,
        null,
      ],
      pbrDefines,
    );
    const surface = bindPositional(getMaterialSurface, [scalarPBR]);

    const faceDefines = {
      HAS_INDICES: false,
      HAS_SEGMENTS: false,
      FLAT_NORMALS: false,
      UNWELDED_COLORS: false,
      UNWELDED_NORMALS: false,
      UNWELDED_TANGENTS: false,
      UNWELDED_UVS: false,
      UNWELDED_LOOKUPS: false,
    };

    expect(isComputeSafeSurface(surface)).toBe(true);
    expect(selectBakeMode({ getVertex: getFaceVertex, getSurface: surface }, "shaded")).toEqual({
      mode: "shaded-surface",
    });

    const boundVertex = bindPositional(
      getFaceVertex,
      [
        null,
        null,
        makeDummyStorage("vec4<f32>", 3),
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
      ],
      faceDefines,
    );

    const boundBake = bindBakeShader({
      mode: "shaded-surface",
      totalCount: { current: 3 },
      vertexCount: { current: 3 },
      getVertex: boundVertex,
      getSurface: surface,
      outData: makeDummyStorage("vec4<f32>", 24, true),
    });

    const wgslCode = linkComputeForTest(boundBake, { ...faceDefines, ...pbrDefines });

    expect(wgslCode).toContain("@compute");
    expect(wgslCode).toMatch(/struct _\d+_ShadedVertex/);
    expect(wgslCode).toMatch(/struct _\d+_SurfaceFragment/);
    expect(wgslCode).toContain("var<storage, read_write>");
    expect(wgslCode).not.toMatch(/\btextureSample\s*\(/);
  });

  it("detects fragment-only textureSample surfaces and falls back to shaded-vertex mode", () => {
    const texturedSurface = loadModule(
      `
      @export fn getFakeTexturedSurface(uv: vec2<f32>) -> vec4<f32> {
        return textureSample(tex, samp, uv);
      }
      `,
      "test/textured-surface",
      "getFakeTexturedSurface",
    );

    expect(isComputeSafeSurface({ module: texturedSurface, libs: {} })).toBe(false);

    const selection = selectBakeMode(
      { getVertex: getFaceVertex, getSurface: { module: texturedSurface, libs: {} } },
      "shaded",
    );
    expect(selection.mode).toBe("shaded-vertex");
    expect(selection.fallbackReason).toMatch(/textureSample/);
  });

  it("links bake-shaded-vertex cleanly with getFaceVertex", () => {
    const faceDefines = {
      HAS_INDICES: false,
      HAS_SEGMENTS: false,
      FLAT_NORMALS: false,
      UNWELDED_COLORS: false,
      UNWELDED_NORMALS: false,
      UNWELDED_TANGENTS: false,
      UNWELDED_UVS: false,
      UNWELDED_LOOKUPS: false,
    };
    const boundVertex = bindPositional(
      getFaceVertex,
      [
        null,
        null,
        makeDummyStorage("vec4<f32>", 3),
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
      ],
      faceDefines,
    );
    const boundBake = bindBakeShader({
      mode: "shaded-vertex",
      totalCount: { current: 3 },
      vertexCount: { current: 3 },
      getVertex: boundVertex,
      outData: makeDummyStorage("vec4<f32>", 18, true),
    });

    const wgslCode = linkComputeForTest(boundBake, faceDefines);

    expect(wgslCode).toContain("@compute");
    expect(wgslCode).toMatch(/struct _\d+_ShadedVertex/);
    expect(wgslCode).toContain("var<storage, read_write>");
  });
});
