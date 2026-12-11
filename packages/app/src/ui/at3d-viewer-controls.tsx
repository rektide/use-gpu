import React from 'react';
import { HTML } from '@use-gpu/react';

export type At3dViewerPresetId =
  | 'black-tri'
  | 'awakening'
  | 'triforce-static'
  | 'triforce-animated'
  | 'local';

export type At3dViewerStatus =
  | {
      kind: 'static';
      sceneName: string;
      entityCount: number;
      lightCount: number;
      issueCount: number;
    }
  | {
      kind: 'animated';
      label: string;
      clipName: string | null;
      duration: number;
      nodeTrackCount: number;
      materialTrackCount: number;
      nodeCount: number;
      primitiveCount: number;
    };

export type At3dViewerControlsProps = {
  container?: Element | null;
  preset: At3dViewerPresetId;
  localFileName: string | null;
  paused: boolean;
  speed: number;
  orbitLight: boolean;
  status: At3dViewerStatus | null;
  error: string | null;
  onPresetChange: (preset: At3dViewerPresetId) => void;
  onTogglePaused: () => void;
  onSpeedChange: (speed: number) => void;
  onToggleOrbitLight: () => void;
  onLocalFile: (file: File) => void;
};

const PANEL_STYLE: React.CSSProperties = {
  position: 'absolute',
  right: 12,
  top: 12,
  width: 316,
  padding: '12px 14px',
  background: 'rgba(10, 14, 22, 0.9)',
  color: '#e6edf3',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: 12,
  lineHeight: 1.45,
  borderRadius: 6,
  border: '1px solid rgba(255,255,255,0.14)',
  zIndex: 120,
};

const BTN_STYLE: React.CSSProperties = {
  padding: '6px 8px',
  borderRadius: 4,
  border: '1px solid rgba(255,255,255,0.2)',
  background: '#1f2937',
  color: '#f8fafc',
  cursor: 'pointer',
  fontSize: 11,
  fontFamily: 'inherit',
};

const PRESETS: { id: Exclude<At3dViewerPresetId, 'local'>; label: string }[] = [
  { id: 'black-tri', label: 'Black Triangle' },
  { id: 'awakening', label: 'Awakening (Anim)' },
  { id: 'triforce-static', label: 'Triforce (3x Ref)' },
  { id: 'triforce-animated', label: 'Triforce (Anim)' },
];

const SPEEDS = [0.5, 1, 2];

export const At3dViewerControls = (props: At3dViewerControlsProps) => {
  const {
    container,
    preset,
    localFileName,
    paused,
    speed,
    orbitLight,
    status,
    error,
    onPresetChange,
    onTogglePaused,
    onSpeedChange,
    onToggleOrbitLight,
    onLocalFile,
  } = props;

  const target = container ?? document.querySelector('#use-gpu .canvas');
  if (!target) return null;

  const isAnimatedPreset =
    preset === 'awakening' || preset === 'triforce-animated' || preset === 'local';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onLocalFile(file);
    }
    e.target.value = '';
  };

  return (
    <HTML container={target} style={PANEL_STYLE}>
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <strong>AT3D Scene &amp; GLB Viewer</strong>
          <span style={{ color: '#94a3b8', fontSize: 10 }}>
            {isAnimatedPreset ? '<At3dAnimatedModel>' : '<At3dScene>'}
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 6,
            marginBottom: 10,
          }}
        >
          {PRESETS.map(({ id, label }) => {
            const active = preset === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onPresetChange(id)}
                style={{
                  ...BTN_STYLE,
                  background: active ? '#0f766e' : '#1f2937',
                  borderColor: active ? '#14b8a6' : 'rgba(255,255,255,0.18)',
                  fontWeight: active ? 600 : 400,
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            marginBottom: 10,
          }}
        >
          <button
            type="button"
            onClick={onTogglePaused}
            disabled={!isAnimatedPreset && !orbitLight}
            style={{
              ...BTN_STYLE,
              flex: '0 0 72px',
              background: paused ? '#2563eb' : '#334155',
              borderColor: paused ? '#3b82f6' : 'rgba(255,255,255,0.2)',
              opacity: !isAnimatedPreset && !orbitLight ? 0.45 : 1,
              cursor: !isAnimatedPreset && !orbitLight ? 'not-allowed' : 'pointer',
            }}
          >
            {paused ? 'Play' : 'Pause'}
          </button>

          <div style={{ display: 'flex', gap: 4, flex: 1 }}>
            {SPEEDS.map((s) => {
              const active = speed === s;
              return (
                <button
                  key={s}
                  type="button"
                  disabled={!isAnimatedPreset && !orbitLight}
                  onClick={() => onSpeedChange(s)}
                  style={{
                    ...BTN_STYLE,
                    flex: 1,
                    background: active ? '#b45309' : '#1f2937',
                    borderColor: active ? '#f59e0b' : 'rgba(255,255,255,0.18)',
                    opacity: !isAnimatedPreset && !orbitLight ? 0.45 : 1,
                    cursor: !isAnimatedPreset && !orbitLight ? 'not-allowed' : 'pointer',
                  }}
                >
                  {s}×
                </button>
              );
            })}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            marginBottom: 10,
          }}
        >
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              cursor: 'pointer',
              userSelect: 'none',
              color: '#e2e8f0',
            }}
          >
            <input
              type="checkbox"
              checked={orbitLight}
              onChange={onToggleOrbitLight}
              style={{ margin: 0 }}
            />
            Orbiting golden light
          </label>

          <label
            style={{
              ...BTN_STYLE,
              display: 'inline-block',
              background: preset === 'local' ? '#0f766e' : '#1f2937',
              borderColor: preset === 'local' ? '#14b8a6' : 'rgba(255,255,255,0.22)',
            }}
          >
            Open .glb…
            <input
              type="file"
              accept=".glb,model/gltf-binary"
              onChange={handleFileChange}
              style={{ display: 'none' }}
            />
          </label>
        </div>

        {preset === 'local' && localFileName && (
          <div style={{ color: '#5eead4', marginBottom: 8, wordBreak: 'break-all' }}>
            Local file: {localFileName}
          </div>
        )}

        {error && (
          <div style={{ color: '#f87171', marginBottom: 8 }}>
            Error: {error}
          </div>
        )}

        <div
          style={{
            paddingTop: 8,
            borderTop: '1px solid rgba(255,255,255,0.12)',
            color: '#cbd5e1',
          }}
        >
          {!status ? (
            <div style={{ color: '#94a3b8' }}>Loading asset…</div>
          ) : status.kind === 'static' ? (
            <>
              <div>Scene: <strong>{status.sceneName}</strong></div>
              <div>
                Entities: {status.entityCount} · Lights: {status.lightCount}
                {status.issueCount > 0 ? ` · ${status.issueCount} issue(s)` : ''}
              </div>
            </>
          ) : (
            <>
              <div>
                Model: <strong>{status.label}</strong> ({status.nodeCount} node{status.nodeCount === 1 ? '' : 's'}, {status.primitiveCount} prim{status.primitiveCount === 1 ? '' : 's'})
              </div>
              {status.clipName ? (
                <div>
                  Clip: <strong>{status.clipName}</strong> · {status.duration.toFixed(1)}s · {status.nodeTrackCount} TRS / {status.materialTrackCount} PBR tracks
                </div>
              ) : (
                <div style={{ color: '#94a3b8' }}>Static GLB (0 animation clips)</div>
              )}
            </>
          )}
        </div>
      </div>
    </HTML>
  );
};
