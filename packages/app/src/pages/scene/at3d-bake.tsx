import type { LC, PropsWithChildren } from '@use-gpu/live';
import type { Emit, GPUGeometry } from '@use-gpu/core';
import type { At3dCaptureResult } from '@use-gpu/at3d';

import React, { Gather, useCallback, useOne, useState } from '@use-gpu/live';
import { vec3 } from 'gl-matrix';
import { seq } from '@use-gpu/core';

import {
  AmbientLight,
  DirectionalLight,
  Environment,
  GeometryData,
  LinearRGB,
  LoadingSpinner,
  OrbitCamera,
  Pass,
  PBRMaterial,
  PointLight,
  makeBoxGeometry,
} from '@use-gpu/workbench';
import { Sampler } from '@use-gpu/frame';
import { Cursor, OrbitControls } from '@use-gpu/interact';
import { Plot, Polar, Surface } from '@use-gpu/plot';
import { Instances, Node, Scene } from '@use-gpu/scene';
import { At3dCapture, At3dObject, At3dScene } from '@use-gpu/at3d';

import { InfoBox } from '../../ui/info-box';
import { At3dBakeControls, BakeViewMode } from '../../ui/at3d-bake-controls';

const π = Math.PI;
const RING_COUNT = 12;

const RING_ITEMS = seq(RING_COUNT).map((i) => {
  const theta = (i / RING_COUNT) * Math.PI * 2;
  return {
    position: [Math.cos(theta) * 1.45, 0.85 + Math.sin(theta * 3) * 0.18, Math.sin(theta) * 1.45] as [
      number,
      number,
      number,
    ],
    rotation: [i * 22, (theta * 180) / Math.PI, i * 15] as [number, number, number],
    scale: [0.22, 0.22, 0.22] as [number, number, number],
  };
});

export const SceneAt3dBakePage: LC = () => {
  const cubeGeometry = useOne(() => makeBoxGeometry({ width: 1 }));
  const [captureId, setCaptureId] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [viewMode, setViewMode] = useState<BakeViewMode>('live');
  const [result, setResult] = useState<At3dCaptureResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleBake = useCallback(() => {
    setError(null);
    setCapturing(true);
    setCaptureId((id) => id + 1);
  }, []);

  const handleCaptured = useCallback((res: At3dCaptureResult) => {
    setCapturing(false);
    setResult(res);
    setViewMode((prev) => (prev === 'live' ? 'side-by-side' : prev));
  }, []);

  const handleError = useCallback((err: unknown) => {
    setCapturing(false);
    setError(err instanceof Error ? err.message : String(err));
  }, []);

  const showLive = viewMode === 'live' || viewMode === 'side-by-side';
  const showReimported = (viewMode === 'reimported' || viewMode === 'side-by-side') && result != null;
  // Keep live scene at world origin so re-baking in Split mode always bakes centered at (0,0,0),
  // and offset the re-imported <At3dScene> beside it when comparing side-by-side.
  const reimportOffset: [number, number, number] = viewMode === 'side-by-side' ? [4.2, 0, 0] : [0, 0, 0];

  const liveProceduralScene = (mesh: GPUGeometry) => (
    <At3dCapture
      captureId={captureId}
      name="Polar Ripple Studio"
      description="Non-linear Polar surface + instanced metallic ring baked via GPU @compute"
      did="did:plc:usegpu"
      sceneRkey="polar-ripple-studio"
      license="cc0"
      spawnPoint={{ position: [0, 2.2, 6.5] }}
      glbOptions={{ optimize: { weld: true, dedup: true, prune: true } }}
      onCaptured={handleCaptured}
      onError={handleError}
    >
      <AmbientLight color="#cfdfff" intensity={0.3} />
      <DirectionalLight position={[5, 8, 6]} color="#fff5e0" intensity={1.8} />
      <PointLight position={[-3, 3.5, 2]} color="#68c2ff" intensity={22} />

      <At3dObject name="PolarRipple" rkey="polar-ripple">
        <Plot>
          <Polar
            bend={1}
            axes="xzy"
            range={[[-π, π], [0.25, 1.75], [-1, 1]]}
            scale={[1, 1, 0.55]}
          >
            <Sampler
              axes="xy"
              format="vec4<f32>"
              size={[36, 18]}
              items={2}
              as={['positions', 'colors']}
              expr={(emit: Emit, x: number, y: number) => {
                const wave = Math.sin(y * 5.0) * Math.cos(x * 3.0) * 0.42;
                emit(x, y, wave, 1);
                const t = (wave + 0.45) / 0.9;
                emit(0.15 + 0.75 * t, 0.35 + 0.45 * (1 - t), 0.92 - 0.5 * t, 1);
              }}
            >
              <PBRMaterial roughness={0.35} metalness={0.2}>
                <Surface shaded side="both" />
              </PBRMaterial>
            </Sampler>
          </Polar>
        </Plot>
      </At3dObject>

      <At3dObject name="MetallicRing" rkey="metallic-ring">
        <Scene inherit>
          <PBRMaterial albedo="#f4b942" metalness={0.85} roughness={0.22}>
            <Instances
              mesh={mesh}
              shaded
              render={(Instance) => (
                <>
                  {RING_ITEMS.map((item, idx) => (
                    <Instance
                      key={idx}
                      position={item.position}
                      rotation={item.rotation}
                      scale={item.scale}
                    />
                  ))}
                </>
              )}
            />
          </PBRMaterial>
        </Scene>
      </At3dObject>
    </At3dCapture>
  );

  return (
    <>
      <InfoBox>
        Author in Use.GPU (&lt;Polar&gt; surface + &lt;Instances&gt;) → Bake via GPU @compute → Re-import via &lt;At3dScene&gt;
      </InfoBox>
      <At3dBakeControls
        viewMode={viewMode}
        capturing={capturing}
        result={result}
        error={error}
        onBake={handleBake}
        onViewModeChange={setViewMode}
      />
      <Gather
        children={<GeometryData {...cubeGeometry} />}
        then={([mesh]: [GPUGeometry]) => (
          <LinearRGB tonemap="aces">
            <Cursor cursor="move" />
            <Camera>
              <Pass lights>
                <Environment preset="park" gain={0.65}>
                  {showLive ? liveProceduralScene(mesh) : null}

                  {showReimported && result ? (
                    <Node position={reimportOffset}>
                      <At3dScene bundle={result.bundle} fallback={<LoadingSpinner />} />
                    </Node>
                  ) : null}
                </Environment>
              </Pass>
            </Camera>
          </LinearRGB>
        )}
      />
    </>
  );
};

const CAMERA_TARGET: [number, number, number] = [0, 0.45, 0];

const Camera = ({ children }: PropsWithChildren<object>) => (
  <OrbitControls
    radius={7.5}
    bearing={0.35}
    pitch={0.42}
    target={CAMERA_TARGET}
    render={(radius: number, bearing: number, pitch: number, target: vec3) => (
      <OrbitCamera radius={radius} bearing={bearing} pitch={pitch} target={target}>
        {children}
      </OrbitCamera>
    )}
  />
);
