import type { LC, PropsWithChildren } from '@use-gpu/live';
import type {
  At3dAnimatedModelLoadedInfo,
  At3dModelRecord,
  At3dSceneRecord,
  AtUri,
  NormalizedScene,
  ResolvedModelAsset,
} from '@use-gpu/at3d';

import React, { useAwait, useCallback, useState } from '@use-gpu/live';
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
  createStaticAssetSource,
} from '@use-gpu/at3d';

import { InfoBox } from '../../ui/info-box';
import {
  At3dViewerControls,
  At3dViewerPresetId,
  At3dViewerStatus,
} from '../../ui/at3d-viewer-controls';

type StaticPresetConfig = {
  sceneUri: AtUri;
  sceneUrl: string;
  modelUri: AtUri;
  modelUrl: string;
  glbUrl: string;
};

const STATIC_PRESETS: Record<'black-tri' | 'triforce-static', StaticPresetConfig> = {
  'black-tri': {
    sceneUri: 'at://did:plc:local/app.at3d.scene/black-tri',
    sceneUrl: '/at3d/black-tri/scene.json',
    modelUri: 'at://did:plc:local/app.at3d.model/black-triangle',
    modelUrl: '/at3d/black-tri/model.json',
    glbUrl: '/at3d/black-tri/triangle.glb',
  },
  'triforce-static': {
    sceneUri: 'at://did:plc:local/app.at3d.scene/triforce',
    sceneUrl: '/at3d/tri/scene.json',
    modelUri: 'at://did:plc:local/app.at3d.model/triforce-piece',
    modelUrl: '/at3d/tri/model.json',
    glbUrl: '/at3d/tri/triforce-piece.glb',
  },
};

const ANIMATED_PRESET_URLS: Record<'awakening' | 'triforce-animated', { url: string; label: string }> = {
  awakening: {
    url: '/at3d/black-tri/awakening.glb',
    label: 'awakening.glb',
  },
  'triforce-animated': {
    url: '/at3d/tri/triforce-animated.glb',
    label: 'triforce-animated.glb',
  },
};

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

type LoadedStaticScene = {
  scene: At3dSceneRecord;
  models: Record<AtUri, ResolvedModelAsset>;
};

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch "${url}": ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

async function loadStaticPreset(config: StaticPresetConfig): Promise<LoadedStaticScene> {
  const [sceneRecord, modelRecord] = await Promise.all([
    fetchJson<At3dSceneRecord>(config.sceneUrl),
    fetchJson<At3dModelRecord>(config.modelUrl),
  ]);

  const source = createStaticAssetSource({
    scenes: {
      [config.sceneUri]: sceneRecord,
    },
    models: {
      [config.modelUri]: {
        record: modelRecord,
        glbUrl: config.glbUrl,
      },
    },
  });

  const resolvedScene = await source.getScene(config.sceneUri);
  const uniqueModelRefs = new Set<AtUri>();
  for (const obj of resolvedScene.record.objects ?? []) {
    if (obj.modelRef) uniqueModelRefs.add(obj.modelRef);
  }

  const models: Record<AtUri, ResolvedModelAsset> = {};
  await Promise.all(
    Array.from(uniqueModelRefs).map(async (ref) => {
      models[ref] = await source.getModel(ref);
    }),
  );

  return {
    scene: resolvedScene.record,
    models,
  };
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

type LocalGlbPayload = {
  name: string;
  bytes: Uint8Array;
};

export const SceneAt3dViewerPage: LC = () => {
  const [preset, setPreset] = useState<At3dViewerPresetId>('triforce-animated');
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [orbitLight, setOrbitLight] = useState(true);
  const [localGlb, setLocalGlb] = useState<LocalGlbPayload | null>(null);
  const [status, setStatus] = useState<At3dViewerStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const staticConfig =
    preset === 'black-tri' || preset === 'triforce-static'
      ? STATIC_PRESETS[preset]
      : null;

  const [loadedStatic, staticError] = useAwait(async () => {
    if (!staticConfig) return null;
    return loadStaticPreset(staticConfig);
  }, [staticConfig]);

  const handlePresetChange = useCallback((next: At3dViewerPresetId) => {
    setError(null);
    setStatus(null);
    setPreset(next);
  }, []);

  const handleTogglePaused = useCallback(() => {
    setPaused((p) => !p);
  }, []);

  const handleToggleOrbitLight = useCallback(() => {
    setOrbitLight((v) => !v);
  }, []);

  const handleLocalFile = useCallback((file: File) => {
    setError(null);
    setStatus(null);
    file
      .arrayBuffer()
      .then((buf) => {
        setLocalGlb({ name: file.name, bytes: new Uint8Array(buf) });
        setPreset('local');
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
      });
  }, []);

  const handleStaticNormalized = useCallback((scene: NormalizedScene) => {
    setError(null);
    setStatus({
      kind: 'static',
      sceneName: scene.name,
      entityCount: scene.entities.length,
      lightCount: scene.lights.length,
      issueCount: scene.issues.length,
    });
  }, []);

  const activeAnimatedLabel =
    preset === 'local'
      ? localGlb?.name ?? 'local.glb'
      : preset === 'awakening' || preset === 'triforce-animated'
        ? ANIMATED_PRESET_URLS[preset].label
        : '';

  const handleAnimatedLoaded = useCallback(
    (info: At3dAnimatedModelLoadedInfo) => {
      setError(null);
      setStatus({
        kind: 'animated',
        label: activeAnimatedLabel,
        clipName: info.activeClip?.name ?? null,
        duration: getClipDuration(info),
        nodeTrackCount: info.activeClip?.nodeTracks.length ?? 0,
        materialTrackCount: info.activeClip?.materialTracks.length ?? 0,
        nodeCount: info.nodeCount,
        primitiveCount: info.primitiveCount,
      });
    },
    [activeAnimatedLabel],
  );

  const handleAnimatedError = useCallback((err: Error) => {
    setError(err.message);
  }, []);

  const displayError =
    error ??
    (staticError
      ? staticError instanceof Error
        ? staticError.message
        : String(staticError)
      : null);

  const animatedPreset =
    preset === 'awakening' || preset === 'triforce-animated'
      ? ANIMATED_PRESET_URLS[preset]
      : null;

  const isAnimatedMode = animatedPreset != null || (preset === 'local' && localGlb != null);

  return (
    <>
      <InfoBox>
        AT3D Scene &amp; Reversible Animated GLB Viewer — live &lt;At3dScene&gt; + &lt;At3dAnimatedModel&gt; (&lt;Animate&gt; wrapping &lt;Node&gt; &amp; &lt;PBRMaterial&gt;)
      </InfoBox>

      <At3dViewerControls
        preset={preset}
        localFileName={localGlb?.name ?? null}
        paused={paused}
        speed={speed}
        orbitLight={orbitLight}
        status={status}
        error={displayError}
        onPresetChange={handlePresetChange}
        onTogglePaused={handleTogglePaused}
        onSpeedChange={setSpeed}
        onToggleOrbitLight={handleToggleOrbitLight}
        onLocalFile={handleLocalFile}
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
              {staticConfig ? (
                loadedStatic ? (
                  <At3dScene
                    scene={loadedStatic.scene}
                    models={loadedStatic.models}
                    onNormalized={handleStaticNormalized}
                    fallback={<LoadingSpinner />}
                  />
                ) : (
                  <LoadingSpinner />
                )
              ) : isAnimatedMode ? (
                <>
                  <AmbientLight color="#1e2636" intensity={0.28} />
                  <DirectionalLight position={[4, 7, 5]} color="#fff2d0" intensity={1.7} />
                  <PointLight position={[-3.2, -0.6, -2.0]} color="#68c2ff" intensity={14} />

                  <At3dAnimatedModel
                    url={animatedPreset?.url}
                    data={preset === 'local' ? localGlb?.bytes : undefined}
                    paused={paused}
                    speed={speed}
                    onLoaded={handleAnimatedLoaded}
                    onError={handleAnimatedError}
                    fallback={<LoadingSpinner />}
                  />
                </>
              ) : (
                <LoadingSpinner />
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
