import React from 'react';
import { saveAs } from 'file-saver';
import { HTML } from '@use-gpu/react';
import type { At3dCaptureResult } from '@use-gpu/at3d';

export type BakeViewMode = 'live' | 'reimported' | 'side-by-side';

export type At3dBakeControlsProps = {
  container?: Element | null;
  viewMode: BakeViewMode;
  capturing: boolean;
  result: At3dCaptureResult | null;
  error: string | null;
  onBake: () => void;
  onViewModeChange: (mode: BakeViewMode) => void;
};

const PANEL_STYLE: React.CSSProperties = {
  position: 'absolute',
  right: 12,
  top: 12,
  width: 310,
  padding: '12px 14px',
  background: 'rgba(10, 14, 22, 0.88)',
  color: '#e6edf3',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: 12,
  lineHeight: 1.45,
  borderRadius: 6,
  border: '1px solid rgba(255,255,255,0.14)',
  zIndex: 120,
};

const BTN_STYLE: React.CSSProperties = {
  padding: '6px 10px',
  borderRadius: 4,
  border: '1px solid rgba(255,255,255,0.22)',
  background: '#1f2937',
  color: '#f8fafc',
  cursor: 'pointer',
  fontSize: 12,
  fontFamily: 'inherit',
};

const PRIMARY_BTN_STYLE: React.CSSProperties = {
  ...BTN_STYLE,
  background: '#2563eb',
  borderColor: '#3b82f6',
  fontWeight: 600,
};

export const At3dBakeControls = (props: At3dBakeControlsProps) => {
  const {
    container,
    viewMode,
    capturing,
    result,
    error,
    onBake,
    onViewModeChange,
  } = props;

  const target = container ?? document.querySelector('#use-gpu .canvas');
  if (!target) return null;

  const downloadSceneJson = () => {
    if (!result) return;
    const payload = JSON.stringify(
      {
        sceneUri: result.bundle.sceneUri,
        scene: result.bundle.scene,
        models: result.bundle.models,
      },
      null,
      2,
    );
    saveAs(new Blob([payload], { type: 'application/json' }), 'at3d-scene.json');
  };

  const downloadModelGlb = (uri: string, name: string, blobKey: string) => {
    if (!result) return;
    const bytes = result.bundle.blobs[blobKey];
    if (!bytes) return;
    const safeName = (name || uri.split('/').pop() || 'model').replace(/[^A-Za-z0-9._-]+/g, '-');
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    saveAs(new Blob([copy], { type: 'model/gltf-binary' }), `${safeName}.glb`);
  };

  const modeButton = (mode: BakeViewMode, label: string) => {
    const active = viewMode === mode;
    const disabled = mode !== 'live' && !result;
    return (
      <button
        key={mode}
        type="button"
        disabled={disabled}
        onClick={() => onViewModeChange(mode)}
        style={{
          ...BTN_STYLE,
          flex: 1,
          background: active ? '#0f766e' : '#1f2937',
          borderColor: active ? '#14b8a6' : 'rgba(255,255,255,0.18)',
          opacity: disabled ? 0.45 : 1,
          cursor: disabled ? 'not-allowed' : 'pointer',
        }}
      >
        {label}
      </button>
    );
  };

  return (
    <HTML container={target} style={PANEL_STYLE}>
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <strong>Use.GPU → AT3D Bake</strong>
        <button type="button" onClick={onBake} disabled={capturing} style={PRIMARY_BTN_STYLE}>
          {capturing ? 'Baking…' : 'Bake to at3d'}
        </button>
      </div>

      <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
        {modeButton('live', 'Live')}
        {modeButton('reimported', 'Re-Imported')}
        {modeButton('side-by-side', 'Split')}
      </div>

      {error && (
        <div style={{ color: '#f87171', marginBottom: 8 }}>
          Error: {error}
        </div>
      )}

      {result ? (
        <div>
          <div style={{ marginBottom: 8, color: '#cbd5e1' }}>
            <div>Models: {result.stats.modelCount} ({result.stats.drawCount} draws)</div>
            <div>
              Triangles: {result.stats.activeTriangles} active
              {result.stats.culledTriangles > 0 ? ` (${result.stats.culledTriangles} culled)` : ''}
            </div>
            <div>Lights captured: {result.stats.lightCount}</div>
            <div>
              GLB total: {(result.stats.totalGlbBytes / 1024).toFixed(1)} KB ({result.stats.durationMs.toFixed(0)} ms)
            </div>
          </div>

          {result.warnings.length > 0 && (
            <div style={{ color: '#fbbf24', marginBottom: 8 }}>
              {result.warnings.map((w, i) => (
                <div key={i}>⚠ {w.label ? `[${w.label}] ` : ''}{w.message}</div>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button type="button" onClick={downloadSceneJson} style={BTN_STYLE}>
              Download scene.json
            </button>
            {Object.entries(result.bundle.models).map(([uri, model]) => {
              const blobKey = 'model' in model.data ? model.data.model.ref.$link : null;
              if (!blobKey) return null;
              return (
                <button
                  key={uri}
                  type="button"
                  onClick={() => downloadModelGlb(uri, model.name, blobKey)}
                  style={BTN_STYLE}
                >
                  {model.name}.glb
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div style={{ color: '#94a3b8' }}>
          Click <strong>Bake to at3d</strong> to run the GPU @compute capture pass on the live Polar wave + instanced ring and re-import the baked .glb bundle.
        </div>
      )}
      </div>
    </HTML>
  );
};
