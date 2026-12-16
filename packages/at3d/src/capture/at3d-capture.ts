/**
 * `<At3dCapture>` — GPU compute geometry & Tier-1 material capture pass for
 * `use.gpu` scenes.
 *
 * Wraps any live `use.gpu` subtree inside a `<Pass>`:
 * - Keeps normal 60fps rendering running untouched by forwarding `VariantContext`
 *   and `LightContext` to their parent providers.
 * - When `captureId > 0` increments, attaches a lightweight `@compute` bake
 *   variant (`RenderDispatch` in `phase: 'post'` + `Readback`) to every
 *   capturable triangle `VirtualDraw` in the subtree.
 * - Assembles readback buffers into glTF 2.0 `.glb` blobs via `buildGlb()`,
 *   converts intercepted Use.GPU lights, and emits a portable `At3dBundle`.
 */

import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { TypedArray } from '@use-gpu/core';
import type { Light, VirtualDraw, VariantContextProps } from '@use-gpu/workbench';

import {
  memo,
  provide,
  use,
  useCallback,
  useContext,
  useFiberId,
  useMemo,
  useOne,
  useRef,
  useResource,
} from '@use-gpu/live';
import { resolve } from '@use-gpu/core';
import { QueueReconciler } from '@use-gpu/frame';
import {
  LightContext,
  Readback,
  RenderDispatch,
  VariantContext,
  useLightContext,
  useScratchSource,
  useShaderRef,
  useVariantContext,
} from '@use-gpu/workbench';

import { buildGlb } from '../glb';
import type { BuildGlbOptions } from '../glb';
import { createAt3dBundle } from '../scene';
import type { BundleTransformInput } from '../scene';
import type { At3dBundle, At3dLicense, At3dSkyboxConfig, Vec3 } from '../types';

import { assembleCapturedDraw, BAKE_VEC4_STRIDE, groupCapturedDraws } from './assemble';
import type { AssembledDraw, CaptureGroupMeta, RawCapturedDraw } from './assemble';
import { bindBakeShader, selectBakeMode } from './bake-shader';
import { CaptureGroupContext } from './at3d-object';
import { convertUseGpuLights } from './lights';

const { signal } = QueueReconciler;

export type At3dCaptureWarning = {
  code: string;
  label?: string;
  message: string;
};

export type At3dCaptureStats = {
  captureId: number;
  drawCount: number;
  modelCount: number;
  lightCount: number;
  activeTriangles: number;
  culledTriangles: number;
  totalGlbBytes: number;
  durationMs: number;
};

export type At3dCaptureResult = {
  bundle: At3dBundle;
  stats: At3dCaptureStats;
  warnings: At3dCaptureWarning[];
};

export type At3dCaptureProps = PropsWithChildren<{
  /**
   * Increment this positive integer (`1`, `2`, ...) to trigger a GPU bake &
   * readback snapshot. Leave `0` (default) for zero capture overhead while
   * rendering live.
   */
  captureId?: number;
  /** Scene display name for the exported `app.at3d.scene`. */
  name?: string;
  description?: string;
  did?: string;
  sceneRkey?: string;
  license?: At3dLicense;
  tags?: string[];
  skybox?: At3dSkyboxConfig;
  spawnPoint?: BundleTransformInput;
  /** Optional options passed to `buildGlb()` (e.g. `{ optimize: { weld: true, dedup: true, prune: true } }`). */
  glbOptions?: BuildGlbOptions;
  /** Called once all active draws for `captureId` have baked and packed into an `At3dBundle`. */
  onCaptured?: (result: At3dCaptureResult) => void;
  /** Called if GPU readback or GLB packing throws. */
  onError?: (error: unknown) => void;
}>;

type CaptureConfigSnapshot = {
  name: string;
  description?: string;
  did?: string;
  sceneRkey?: string;
  license?: At3dLicense;
  tags?: string[];
  skybox?: At3dSkyboxConfig;
  spawnPoint?: BundleTransformInput;
  glbOptions?: BuildGlbOptions;
  onCaptured?: (result: At3dCaptureResult) => void;
  onError?: (error: unknown) => void;
};

type PendingDrawEntry = {
  raw: RawCapturedDraw | null;
  warning?: At3dCaptureWarning;
};

class CaptureSession {
  captureId = 0;
  captureStartedAt = 0;
  activeDraws = new Set<number>();
  lights = new Map<number, Light>();
  config: CaptureConfigSnapshot = { name: 'Captured Scene' };

  private resultsByCapture = new Map<number, Map<number, PendingDrawEntry>>();
  private finalizedCaptures = new Set<number>();
  private variantCache = new Map<string, LC<VirtualDraw>>();

  beginCapture(id: number): void {
    if (id <= 0 || id === this.captureId) return;
    this.captureId = id;
    this.captureStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.resultsByCapture.set(id, new Map());
  }

  registerDraw(id: number): void {
    this.activeDraws.add(id);
  }

  unregisterDraw(id: number): void {
    this.activeDraws.delete(id);
  }

  recordDrawResult(
    captureId: number,
    drawId: number,
    entry: PendingDrawEntry,
  ): void {
    if (captureId <= 0 || this.finalizedCaptures.has(captureId)) return;

    let bucket = this.resultsByCapture.get(captureId);
    if (!bucket) {
      bucket = new Map();
      this.resultsByCapture.set(captureId, bucket);
    }
    bucket.set(drawId, entry);

    const expected = this.activeDraws.size;
    if (expected > 0 && bucket.size >= expected) {
      this.finalizedCaptures.add(captureId);
      const snapshot = Array.from(bucket.values());
      this.resultsByCapture.delete(captureId);
      void this.finalizeCapture(captureId, snapshot);
    }
  }

  private async finalizeCapture(
    captureId: number,
    entries: PendingDrawEntry[],
  ): Promise<void> {
    const cfg = this.config;
    try {
      const warnings: At3dCaptureWarning[] = [];
      const assembled: AssembledDraw[] = [];

      for (const entry of entries) {
        if (entry.warning) warnings.push(entry.warning);
        if (!entry.raw) continue;
        const draw = assembleCapturedDraw(entry.raw);
        if (draw) {
          assembled.push(draw);
        }
      }

      const groups = groupCapturedDraws(assembled, cfg.name);
      const bundleModels = [];
      let totalGlbBytes = 0;
      let activeTriangles = 0;
      let culledTriangles = 0;

      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let minZ = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      let maxZ = Number.NEGATIVE_INFINITY;

      for (const group of groups) {
        const built = await buildGlb(group.meshes, {
          name: group.name,
          ...cfg.glbOptions,
        });
        totalGlbBytes += built.glb.byteLength;
        activeTriangles += group.activeTriangles;
        culledTriangles += group.culledTriangles;

        if (built.bounds.min[0] < minX) minX = built.bounds.min[0];
        if (built.bounds.min[1] < minY) minY = built.bounds.min[1];
        if (built.bounds.min[2] < minZ) minZ = built.bounds.min[2];
        if (built.bounds.max[0] > maxX) maxX = built.bounds.max[0];
        if (built.bounds.max[1] > maxY) maxY = built.bounds.max[1];
        if (built.bounds.max[2] > maxZ) maxZ = built.bounds.max[2];

        bundleModels.push({
          ...(group.rkey ? { rkey: group.rkey } : {}),
          name: group.name,
          glb: built.glb,
          metadata: built.metadata,
          ...(cfg.license ? { license: cfg.license } : {}),
        });
      }

      const capturedLights = convertUseGpuLights(Array.from(this.lights.values()));
      const hasBounds = Number.isFinite(minX) && Number.isFinite(maxX);
      const bounds = hasBounds
        ? { min: [minX, minY, minZ] as Vec3, max: [maxX, maxY, maxZ] as Vec3 }
        : undefined;

      const bundle = await createAt3dBundle({
        name: cfg.name,
        ...(cfg.description !== undefined ? { description: cfg.description } : {}),
        ...(cfg.did !== undefined ? { did: cfg.did } : {}),
        ...(cfg.sceneRkey !== undefined ? { sceneRkey: cfg.sceneRkey } : {}),
        ...(cfg.license !== undefined ? { license: cfg.license } : {}),
        ...(cfg.tags !== undefined ? { tags: cfg.tags } : {}),
        ...(cfg.skybox !== undefined ? { skybox: cfg.skybox } : {}),
        ...(cfg.spawnPoint !== undefined ? { spawnPoint: cfg.spawnPoint } : {}),
        ...(bounds ? { bounds } : {}),
        models: bundleModels,
        lights: capturedLights,
      });

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      cfg.onCaptured?.({
        bundle,
        stats: {
          captureId,
          drawCount: assembled.length,
          modelCount: bundleModels.length,
          lightCount: capturedLights.length,
          activeTriangles,
          culledTriangles,
          totalGlbBytes,
          durationMs: Math.max(0, now - this.captureStartedAt),
        },
        warnings,
      });
    } catch (err) {
      cfg.onError?.(err);
    }
  }

  getVariantComponent(
    group: CaptureGroupMeta | null,
    mode: 'shaded-surface' | 'shaded-vertex' | 'solid',
    fallbackReason?: string,
  ): LC<VirtualDraw> {
    const key = `${group ? `${group.rkey ?? ''}::${group.name}` : '__default__'}::${mode}::${fallbackReason ?? ''}`;
    let component = this.variantCache.get(key);
    if (!component) {
      component = makeCaptureDrawVariant(this, group ?? undefined, mode, fallbackReason);
      this.variantCache.set(key, component);
    }
    return component;
  }
}

function getScratchFlags(): number {
  const usage = (globalThis as any).GPUBufferUsage;
  return usage ? usage.STORAGE | usage.COPY_SRC : 0;
}

function getPrimitiveState(pipeline: VirtualDraw['pipeline']): GPUPrimitiveState | undefined {
  if (!pipeline || typeof pipeline !== 'object') return undefined;
  const candidate = '$set' in pipeline ? (pipeline as { $set?: unknown }).$set : pipeline;
  if (candidate && typeof candidate === 'object' && 'primitive' in candidate) {
    const prim = (candidate as { primitive?: unknown }).primitive;
    if (prim && typeof prim === 'object') {
      return ('$set' in prim ? (prim as { $set?: GPUPrimitiveState }).$set : prim) as GPUPrimitiveState;
    }
  }
  return undefined;
}

function makeCaptureDrawVariant(
  session: CaptureSession,
  group: CaptureGroupMeta | undefined,
  mode: 'shaded-surface' | 'shaded-vertex' | 'solid',
  fallbackReason?: string,
): LC<VirtualDraw> {
  return memo((props: VirtualDraw) => {
    const fiberId = useFiberId();
    const { links, defines, pipeline, label } = props;

    useResource(
      (dispose) => {
        session.registerDraw(fiberId);
        dispose(() => session.unregisterDraw(fiberId));
      },
      [fiberId],
    );

    const vec4Stride = BAKE_VEC4_STRIDE[mode];
    const primitiveState = getPrimitiveState(pipeline);
    const doubleSided = primitiveState?.cullMode === 'none';
    const topology = primitiveState?.topology;
    const capturedTopology = topology === 'triangle-strip' ? 'triangle-strip' : 'triangle-list';

    const scratchOptions = useOne(() => ({
      readWrite: true,
      volatile: true,
      reserve: 64,
      flags: getScratchFlags(),
    }));
    const [outData, allocateOutData] = useScratchSource('vec4<f32>', scratchOptions);

    const totalCountRef = useShaderRef(0);
    const vertexCountRef = useShaderRef(0);
    const dispatchedCaptureIdRef = useRef(0);
    const snapshotRef = useRef({
      captureId: 0,
      vertexCount: 0,
      instanceCount: 0,
    });

    const boundBakeShader = useMemo(
      () =>
        bindBakeShader({
          mode,
          totalCount: totalCountRef,
          vertexCount: vertexCountRef,
          getVertex: links.getVertex!,
          getSurface: mode === 'shaded-surface' ? links.getSurface : null,
          outData,
        }),
      [totalCountRef, vertexCountRef, links.getVertex, links.getSurface, outData],
    );

    const shouldDispatchCompute = useCallback(() => {
      return session.captureId > 0 ? session.captureId : false;
    }, []);

    // Gate Readback behind RenderDispatch's onDispatch so async pipeline
    // compilation on frame 1 never triggers a premature readback of empty memory.
    const shouldDispatchReadback = useCallback(() => {
      const id = dispatchedCaptureIdRef.current;
      return id > 0 ? id : false;
    }, []);

    const onDispatch = useCallback(() => {
      const vc = Math.max(0, Math.floor(resolve(props.vertexCount) || 0));
      const ic = Math.max(0, Math.floor(resolve(props.instanceCount) || 0));
      const total = vc * ic;

      totalCountRef.current = total;
      vertexCountRef.current = vc;
      dispatchedCaptureIdRef.current = session.captureId;
      snapshotRef.current = {
        captureId: session.captureId,
        vertexCount: vc,
        instanceCount: ic,
      };

      allocateOutData(Math.max(1, total) * vec4Stride);
    }, [props.vertexCount, props.instanceCount, allocateOutData, vec4Stride]);

    const dispatchSize = useCallback(() => [Math.max(1, totalCountRef.current)], []);

    const onReadback = useCallback(
      (data: TypedArray) => {
        const { captureId, vertexCount, instanceCount } = snapshotRef.current;
        const warning: At3dCaptureWarning | undefined = fallbackReason
          ? {
              code: 'CAPTURE_SURFACE_FALLBACK',
              ...(label ? { label } : {}),
              message: fallbackReason,
            }
          : undefined;

        if (vertexCount <= 0 || instanceCount <= 0) {
          session.recordDrawResult(captureId, fiberId, { raw: null, warning });
          return null;
        }

        const packed =
          data instanceof Float32Array
            ? data
            : new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4);

        session.recordDrawResult(captureId, fiberId, {
          raw: {
            ...(label ? { label } : {}),
            ...(group ? { group } : {}),
            mode,
            topology: capturedTopology,
            doubleSided,
            vertexCount,
            instanceCount,
            packed,
          },
          warning,
        });
        return null;
      },
      [fiberId, label, capturedTopology, doubleSided],
    );

    return [
      use(RenderDispatch, {
        shader: boundBakeShader,
        size: dispatchSize,
        group: [64],
        phase: 'post',
        shouldDispatch: shouldDispatchCompute,
        onDispatch,
        defines,
        label: `At3dBake/${label ?? mode}`,
      }),
      use(Readback, {
        source: outData,
        shouldDispatch: shouldDispatchReadback,
        // oxlint-disable-next-line unicorn/no-thenable -- Use.GPU Readback prop name
        then: onReadback,
      }),
    ];
  }, 'At3dCaptureDraw');
}

export const At3dCapture: LC<At3dCaptureProps> = memo((props: At3dCaptureProps) => {
  const {
    captureId = 0,
    name = 'Captured Use.GPU Scene',
    description,
    did,
    sceneRkey,
    license,
    tags,
    skybox,
    spawnPoint,
    glbOptions,
    onCaptured,
    onError,
    children,
  } = props;

  const session = useOne(() => new CaptureSession());
  session.config = {
    name,
    description,
    did,
    sceneRkey,
    license,
    tags,
    skybox,
    spawnPoint,
    glbOptions,
    onCaptured,
    onError,
  };

  if (captureId > 0) {
    session.beginCapture(captureId);
  }

  const parentUseVariants = useVariantContext();
  const parentUseLight = useLightContext();
  const isCaptureEnabled = captureId > 0;

  const wrappedUseVariants = useMemo<VariantContextProps>(
    () => (virtualDraw: VirtualDraw, hovered: boolean) => {
      const parentResult = parentUseVariants(virtualDraw, hovered);
      const group = useContext(CaptureGroupContext);

      if (!isCaptureEnabled) return parentResult;

      const topology = getPrimitiveState(virtualDraw.pipeline)?.topology;
      const isTriangleTopology =
        topology == null || topology === 'triangle-list' || topology === 'triangle-strip';
      if (!isTriangleTopology || !virtualDraw.links?.getVertex) return parentResult;

      const selection = selectBakeMode(virtualDraw.links, virtualDraw.renderer);
      if (!selection.mode) return parentResult;

      const captureVariant = session.getVariantComponent(
        group,
        selection.mode,
        selection.fallbackReason,
      );
      if (!parentResult) return captureVariant;
      if (Array.isArray(parentResult)) return [...parentResult, captureVariant];
      return [parentResult, captureVariant];
    },
    [parentUseVariants, session, isCaptureEnabled],
  );

  const wrappedUseLight = useCallback(
    (light: Light) => {
      const id = useFiberId();
      useResource(
        (dispose) => {
          session.lights.set(id, light);
          dispose(() => session.lights.delete(id));
        },
        [light],
      );
      parentUseLight(light);
    },
    [parentUseLight, session],
  );

  const wrappedTree = provide(
    LightContext,
    wrappedUseLight,
    provide(VariantContext, wrappedUseVariants, children),
  );

  return captureId > 0 ? [signal(), wrappedTree] : wrappedTree;
}, 'At3dCapture');
