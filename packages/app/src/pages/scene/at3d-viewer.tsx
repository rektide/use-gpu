import type { LC, PropsWithChildren } from '@use-gpu/live';
import type {
  At3dAnimatedModelLoadedInfo,
  At3dModelRecord,
  At3dSceneRecord,
  AtUri,
  NormalizedScene,
  ResolvedModelAsset,
} from '@use-gpu/at3d';

import React, { useAwait, useCallback, useMemo, useState } from '@use-gpu/live';
import { vec3 } from 'gl-matrix';

import { Animate } from '@use-gpu/frame';
import {
  AmbientLight,
  DirectionalLight,
  Environment,
  LinearRGB,
  LoadingSpinner,
  OrbitCamera,
  Pass,
  PointLight,
} from '@use-gpu/workbench';
import { Cursor, OrbitControls } from '@use-gpu/interact';
import {
  At3dAnimatedModel,
  At3dScene,
  formatReversedUseGpuTsx,
} from '@use-gpu/at3d';

import { InfoBox } from '../../ui/info-box';
import {
  At3dViewerControls,
  At3dViewerStatus,
  At3dViewerUrlParams,
} from '../../ui/at3d-viewer-controls';

// Smooth 12-segment circular orbit for the optional golden accent PointLight.
const ORBIT_LIGHT_STEPS = 12;
const ORBIT_LIGHT_DURATION = 8;
const ORBIT_LIGHT_KEYFRAMES = Array.from({ length: ORBIT_LIGHT_STEPS + 1 }, (_, i) => {
  const u = i / ORBIT_LIGHT_STEPS;
  const theta = u * Math.PI * 2;
  const radius = 2.6;
  return {
    time: u * ORBIT_LIGHT_DURATION,
    value: [
      Math.cos(theta) * radius,
      0.85 + Math.sin(theta * 2) * 0.45,
      Math.sin(theta) * radius,
    ] as [number, number, number],
  };
});

type LoadedScenePayload = {
  sourceLabel: string;
  scene: At3dSceneRecord;
  models: Record<AtUri, ResolvedModelAsset>;
  matchedModels: number;
  missingModels: number;
};

type ViewerSource =
  | { kind: 'empty' }
  | { kind: 'glb-url'; url: string; label: string }
  | { kind: 'glb-bytes'; bytes: Uint8Array; label: string }
  | { kind: 'scene-url'; sceneUrl: string; modelUrl?: string; glbUrl?: string }
  | { kind: 'scene-local'; payload: LoadedScenePayload };

type InitialQueryConfig = {
  urlParams: At3dViewerUrlParams;
  source: ViewerSource;
  paused: boolean;
  speed: number;
  orbitLight: boolean;
  clipParam: string | null;
};

function basenameFromUrl(url: string): string {
  const clean = url.split(/[?#]/)[0];
  const parts = clean.split('/').filter(Boolean);
  return parts[parts.length - 1] || url;
}

function readInitialQueryConfig(): InitialQueryConfig {
  const search = typeof window !== 'undefined' ? window.location.search : '';
  const params = new URLSearchParams(search);

  const glbUrl = params.get('glb')?.trim() ?? '';
  const sceneUrl = params.get('scene')?.trim() ?? '';
  const modelUrl = params.get('model')?.trim() ?? '';
  const paused = params.get('paused') === '1' || params.get('paused') === 'true';
  const rawSpeed = Number(params.get('speed'));
  const speed = Number.isFinite(rawSpeed) && rawSpeed > 0 ? rawSpeed : 1;
  const orbitLightParam = params.get('orbitLight');
  const orbitLight = orbitLightParam === null ? true : orbitLightParam !== '0' && orbitLightParam !== 'false';
  const clipParam = params.get('clip')?.trim() || null;

  let source: ViewerSource = { kind: 'empty' };
  if (sceneUrl) {
    source = {
      kind: 'scene-url',
      sceneUrl,
      modelUrl: modelUrl || undefined,
      glbUrl: glbUrl || undefined,
    };
  } else if (glbUrl) {
    source = {
      kind: 'glb-url',
      url: glbUrl,
      label: basenameFromUrl(glbUrl),
    };
  }

  return {
    urlParams: { glbUrl, sceneUrl, modelUrl },
    source,
    paused,
    speed,
    orbitLight,
    clipParam,
  };
}

function syncUrlQueryParams(next: At3dViewerUrlParams): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (next.glbUrl) url.searchParams.set('glb', next.glbUrl);
  else url.searchParams.delete('glb');

  if (next.sceneUrl) url.searchParams.set('scene', next.sceneUrl);
  else url.searchParams.delete('scene');

  if (next.modelUrl) url.searchParams.set('model', next.modelUrl);
  else url.searchParams.delete('model');

  window.history.replaceState(null, '', url.toString());
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch "${url}": ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch "${url}": ${res.status} ${res.statusText}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

function makeSyntheticModelRecord(uri: AtUri, name: string, byteLength: number): At3dModelRecord {
  const now = new Date().toISOString();
  return {
    $type: 'app.at3d.model',
    name,
    format: 'gltf',
    data: {
      $type: 'app.at3d.model#gltfData',
      model: {
        $type: 'blob',
        ref: { $link: uri },
        mimeType: 'model/gltf-binary',
        size: byteLength,
      },
    },
    createdAt: now,
    updatedAt: now,
  };
}

function isSceneRecordJson(obj: unknown): obj is At3dSceneRecord {
  if (!obj || typeof obj !== 'object') return false;
  const rec = obj as Record<string, unknown>;
  if (rec.$type === 'app.at3d.scene') return true;
  if (rec.$type === 'app.at3d.model') return false;
  return Array.isArray(rec.objects) || Array.isArray(rec.lights);
}

function isModelRecordJson(obj: unknown): obj is At3dModelRecord {
  if (!obj || typeof obj !== 'object') return false;
  const rec = obj as Record<string, unknown>;
  if (rec.$type === 'app.at3d.model') return true;
  return typeof rec.format === 'string' && typeof rec.data === 'object' && rec.data !== null;
}

function wireSceneModels(
  scene: At3dSceneRecord,
  modelRecords: At3dModelRecord[],
  glbFiles: { name: string; bytes: Uint8Array }[],
  sourceLabel: string,
): LoadedScenePayload {
  const uniqueModelRefs = new Set<AtUri>();
  for (const obj of scene.objects ?? []) {
    if (obj.modelRef) uniqueModelRefs.add(obj.modelRef);
  }

  const models: Record<AtUri, ResolvedModelAsset> = {};
  let matchedModels = 0;
  let missingModels = 0;

  for (const ref of uniqueModelRefs) {
    const rkey = (ref.split('/').pop() ?? '').toLowerCase();

    const matchedGlb =
      glbFiles.find((f) => f.name.replace(/\.glb$/i, '').toLowerCase() === rkey) ??
      glbFiles.find((f) => {
        const stem = f.name.replace(/\.glb$/i, '').toLowerCase();
        return rkey.length > 0 && (stem.includes(rkey) || rkey.includes(stem));
      }) ??
      (glbFiles.length === 1 ? glbFiles[0] : undefined);

    const matchedModelRecord =
      modelRecords.find((m) => m.name.toLowerCase().replace(/\s+/g, '-') === rkey) ??
      (modelRecords.length === 1 ? modelRecords[0] : undefined);

    if (matchedGlb) {
      models[ref] = {
        uri: ref,
        record:
          matchedModelRecord ??
          makeSyntheticModelRecord(ref, matchedGlb.name, matchedGlb.bytes.byteLength),
        glb: matchedGlb.bytes,
      };
      matchedModels++;
    } else if (
      matchedModelRecord &&
      matchedModelRecord.data.$type === 'app.at3d.model#externalData'
    ) {
      models[ref] = {
        uri: ref,
        record: matchedModelRecord,
        externalUrl: matchedModelRecord.data.uri,
      };
      matchedModels++;
    } else {
      missingModels++;
    }
  }

  return {
    sourceLabel,
    scene,
    models,
    matchedModels,
    missingModels,
  };
}

async function loadRemoteSceneSource(
  sceneUrl: string,
  modelUrl?: string,
  glbUrl?: string,
): Promise<LoadedScenePayload> {
  const [sceneRecord, modelRecord, glbBytes] = await Promise.all([
    fetchJson<At3dSceneRecord>(sceneUrl),
    modelUrl ? fetchJson<At3dModelRecord>(modelUrl) : Promise.resolve(null),
    glbUrl ? fetchBytes(glbUrl) : Promise.resolve(null),
  ]);

  const modelRecords = modelRecord ? [modelRecord] : [];
  const glbFiles = glbBytes
    ? [{ name: basenameFromUrl(glbUrl!), bytes: glbBytes }]
    : [];

  return wireSceneModels(
    sceneRecord,
    modelRecords,
    glbFiles,
    basenameFromUrl(sceneUrl),
  );
}

async function loadLocalFiles(files: File[]): Promise<ViewerSource> {
  const glbFiles: { name: string; bytes: Uint8Array }[] = [];
  let sceneRecord: At3dSceneRecord | null = null;
  let sceneFileName = '';
  const modelRecords: At3dModelRecord[] = [];

  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.glb')) {
      const buf = await file.arrayBuffer();
      glbFiles.push({ name: file.name, bytes: new Uint8Array(buf) });
    } else if (lower.endsWith('.json')) {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (isSceneRecordJson(parsed)) {
        sceneRecord = parsed;
        sceneFileName = file.name;
      } else if (isModelRecordJson(parsed)) {
        modelRecords.push(parsed);
      }
    }
  }

  if (sceneRecord) {
    const label =
      files.length > 1
        ? `${sceneFileName} (+${files.length - 1} file${files.length === 2 ? '' : 's'})`
        : sceneFileName;
    return {
      kind: 'scene-local',
      payload: wireSceneModels(sceneRecord, modelRecords, glbFiles, label),
    };
  }

  if (glbFiles.length > 0) {
    return {
      kind: 'glb-bytes',
      bytes: glbFiles[0].bytes,
      label: glbFiles[0].name,
    };
  }

  throw new Error(
    'Unrecognized files. Drop a .glb file, or an app.at3d.scene .json alongside its .glb model file(s).',
  );
}

function getClipDuration(info: At3dAnimatedModelLoadedInfo): number {
  const clip = info.activeClip;
  if (!clip) return 0;
  let maxTime = 0;
  for (const t of clip.nodeTracks) {
    const last = t.keyframes[t.keyframes.length - 1];
    if (last && last.time > maxTime) maxTime = last.time;
  }
  for (const t of clip.materialTracks) {
    const last = t.keyframes[t.keyframes.length - 1];
    if (last && last.time > maxTime) maxTime = last.time;
  }
  return maxTime;
}

export const SceneAt3dViewerPage: LC = () => {
  const initial = useMemo(() => readInitialQueryConfig(), []);

  const [urlParams, setUrlParams] = useState<At3dViewerUrlParams>(initial.urlParams);
  const [source, setSource] = useState<ViewerSource>(initial.source);
  const [clipIndex, setClipIndex] = useState<number>(() => {
    if (initial.clipParam !== null && /^\d+$/.test(initial.clipParam)) {
      return Number(initial.clipParam);
    }
    return 0;
  });
  const [clipNameOverride, setClipNameOverride] = useState<string | undefined>(() => {
    if (initial.clipParam !== null && !/^\d+$/.test(initial.clipParam)) {
      return initial.clipParam;
    }
    return undefined;
  });
  const [paused, setPaused] = useState(initial.paused);
  const [speed, setSpeed] = useState(initial.speed);
  const [orbitLight, setOrbitLight] = useState(initial.orbitLight);
  const [showReversedTsx, setShowReversedTsx] = useState(false);
  const [reversedTsx, setReversedTsx] = useState<string | null>(null);
  const [status, setStatus] = useState<At3dViewerStatus | null>(() => {
    if (initial.source.kind === 'glb-url') {
      return { kind: 'loading', label: initial.source.label };
    }
    if (initial.source.kind === 'scene-url') {
      return { kind: 'loading', label: basenameFromUrl(initial.source.sceneUrl) };
    }
    return null;
  });
  const [error, setError] = useState<string | null>(null);

  const remoteSceneConfig = source.kind === 'scene-url' ? source : null;

  const [loadedRemoteScene, remoteSceneError] = useAwait(async () => {
    if (!remoteSceneConfig) return null;
    return loadRemoteSceneSource(
      remoteSceneConfig.sceneUrl,
      remoteSceneConfig.modelUrl,
      remoteSceneConfig.glbUrl,
    );
  }, [remoteSceneConfig]);

  const activeScenePayload: LoadedScenePayload | null =
    source.kind === 'scene-local'
      ? source.payload
      : source.kind === 'scene-url'
        ? loadedRemoteScene ?? null
        : null;

  const handleLoadUrls = useCallback((next: At3dViewerUrlParams) => {
    setError(null);
    setReversedTsx(null);
    setClipIndex(0);
    setClipNameOverride(undefined);
    setUrlParams(next);
    syncUrlQueryParams(next);

    if (next.sceneUrl) {
      setStatus({ kind: 'loading', label: basenameFromUrl(next.sceneUrl) });
      setSource({
        kind: 'scene-url',
        sceneUrl: next.sceneUrl,
        modelUrl: next.modelUrl || undefined,
        glbUrl: next.glbUrl || undefined,
      });
    } else if (next.glbUrl) {
      const label = basenameFromUrl(next.glbUrl);
      setStatus({ kind: 'loading', label });
      setSource({ kind: 'glb-url', url: next.glbUrl, label });
    } else {
      setStatus(null);
      setSource({ kind: 'empty' });
    }
  }, []);

  const handleLocalFiles = useCallback((files: File[]) => {
    setError(null);
    setReversedTsx(null);
    setClipIndex(0);
    setClipNameOverride(undefined);
    setStatus({
      kind: 'loading',
      label: files.length === 1 ? files[0].name : `${files.length} local files`,
    });

    loadLocalFiles(files)
      .then((nextSource) => {
        setSource(nextSource);
      })
      .catch((err) => {
        setStatus(null);
        setError(err instanceof Error ? err.message : String(err));
      });
  }, []);

  const handleClearAsset = useCallback(() => {
    setError(null);
    setStatus(null);
    setReversedTsx(null);
    setShowReversedTsx(false);
    setSource({ kind: 'empty' });
    const cleared = { glbUrl: '', sceneUrl: '', modelUrl: '' };
    setUrlParams(cleared);
    syncUrlQueryParams(cleared);
  }, []);

  const handleSelectClip = useCallback((idx: number) => {
    setClipNameOverride(undefined);
    setClipIndex(idx);
  }, []);

  const handleTogglePaused = useCallback(() => {
    setPaused((p) => !p);
  }, []);

  const handleToggleOrbitLight = useCallback(() => {
    setOrbitLight((v) => !v);
  }, []);

  const handleToggleReversedTsx = useCallback(() => {
    setShowReversedTsx((v) => !v);
  }, []);

  const handleSceneNormalized = useCallback(
    (scene: NormalizedScene) => {
      if (!activeScenePayload) return;
      setError(null);
      setStatus({
        kind: 'scene',
        sourceLabel: activeScenePayload.sourceLabel,
        sceneName: scene.name,
        entityCount: scene.entities.length,
        lightCount: scene.lights.length,
        issueCount: scene.issues.length,
        matchedModels: activeScenePayload.matchedModels,
        missingModels: activeScenePayload.missingModels,
      });
    },
    [activeScenePayload],
  );

  const activeGlbLabel =
    source.kind === 'glb-bytes' || source.kind === 'glb-url' ? source.label : '';

  const handleAnimatedLoaded = useCallback(
    (info: At3dAnimatedModelLoadedInfo) => {
      setError(null);
      setReversedTsx(
        formatReversedUseGpuTsx(info.scene, { clipIndex: info.activeClipIndex }),
      );
      setStatus({
        kind: 'glb',
        label: activeGlbLabel || info.scene.name,
        clipNames: info.clips.map((c) => c.name),
        activeClipIndex: info.activeClipIndex,
        clipName: info.activeClip?.name ?? null,
        duration: getClipDuration(info),
        nodeTrackCount: info.activeClip?.nodeTracks.length ?? 0,
        materialTrackCount: info.activeClip?.materialTracks.length ?? 0,
        nodeCount: info.nodeCount,
        primitiveCount: info.primitiveCount,
      });
    },
    [activeGlbLabel],
  );

  const handleAnimatedError = useCallback((err: Error) => {
    setStatus(null);
    setReversedTsx(null);
    setError(err.message);
  }, []);

  const displayError =
    error ??
    (remoteSceneError
      ? remoteSceneError instanceof Error
        ? remoteSceneError.message
        : String(remoteSceneError)
      : null);

  const isGlbSource = source.kind === 'glb-url' || source.kind === 'glb-bytes';
  const isSceneSource = source.kind === 'scene-url' || source.kind === 'scene-local';

  return (
    <>
      <InfoBox>
        AT3D Scene &amp; Reversible Animated GLB Viewer — parameterized loader (?glb= / ?scene= / drag-and-drop) + live &lt;At3dAnimatedModel&gt; Use.GPU JSX reversal
      </InfoBox>

      <At3dViewerControls
        urlParams={urlParams}
        paused={paused}
        speed={speed}
        orbitLight={orbitLight}
        showReversedTsx={showReversedTsx}
        reversedTsx={reversedTsx}
        status={status}
        error={displayError}
        onLoadUrls={handleLoadUrls}
        onLocalFiles={handleLocalFiles}
        onClearAsset={handleClearAsset}
        onSelectClip={handleSelectClip}
        onTogglePaused={handleTogglePaused}
        onSpeedChange={setSpeed}
        onToggleOrbitLight={handleToggleOrbitLight}
        onToggleReversedTsx={handleToggleReversedTsx}
      />

      <LinearRGB tonemap="aces">
        <Cursor cursor="move" />
        <Camera>
          <Pass lights>
            {orbitLight ? (
              <Animate
                loop
                ease="linear"
                prop="position"
                keyframes={ORBIT_LIGHT_KEYFRAMES}
                paused={paused}
                speed={speed}
              >
                <PointLight
                  position={[2.6, 0.85, 0]}
                  color="#ffd466"
                  intensity={26}
                />
              </Animate>
            ) : null}

            <Environment preset="park" gain={0.65}>
              {isSceneSource ? (
                activeScenePayload ? (
                  <At3dScene
                    scene={activeScenePayload.scene}
                    models={activeScenePayload.models}
                    onNormalized={handleSceneNormalized}
                    fallback={<LoadingSpinner />}
                  />
                ) : (
                  <LoadingSpinner />
                )
              ) : isGlbSource ? (
                <>
                  <AmbientLight color="#1e2636" intensity={0.28} />
                  <DirectionalLight position={[4, 7, 5]} color="#fff2d0" intensity={1.7} />
                  <PointLight position={[-3.2, -0.6, -2.0]} color="#68c2ff" intensity={14} />

                  <At3dAnimatedModel
                    url={source.kind === 'glb-url' ? source.url : undefined}
                    data={source.kind === 'glb-bytes' ? source.bytes : undefined}
                    clipIndex={clipIndex}
                    clipName={clipNameOverride}
                    paused={paused}
                    speed={speed}
                    onLoaded={handleAnimatedLoaded}
                    onError={handleAnimatedError}
                    fallback={<LoadingSpinner />}
                  />
                </>
              ) : (
                <AmbientLight color="#1e2636" intensity={0.25} />
              )}
            </Environment>
          </Pass>
        </Camera>
      </LinearRGB>
    </>
  );
};

const CAMERA_TARGET: [number, number, number] = [0, 0.05, 0];

const Camera = ({ children }: PropsWithChildren<object>) => (
  <OrbitControls
    radius={4.2}
    bearing={0.35}
    pitch={0.22}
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
