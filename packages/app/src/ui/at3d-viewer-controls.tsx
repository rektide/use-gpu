import React, { useEffect, useState } from 'react';
import { HTML } from '@use-gpu/react';

export type At3dViewerUrlParams = {
  glbUrl: string;
  sceneUrl: string;
  modelUrl: string;
};

export type At3dViewerStatus =
  | {
      kind: 'loading';
      label: string;
    }
  | {
      kind: 'scene';
      sourceLabel: string;
      sceneName: string;
      entityCount: number;
      lightCount: number;
      issueCount: number;
      matchedModels: number;
      missingModels: number;
    }
  | {
      kind: 'glb';
      label: string;
      clipNames: string[];
      activeClipIndex: number;
      clipName: string | null;
      duration: number;
      nodeTrackCount: number;
      materialTrackCount: number;
      nodeCount: number;
      primitiveCount: number;
    };

export type At3dViewerControlsProps = {
  container?: Element | null;
  urlParams: At3dViewerUrlParams;
  paused: boolean;
  speed: number;
  orbitLight: boolean;
  showReversedTsx: boolean;
  reversedTsx: string | null;
  status: At3dViewerStatus | null;
  error: string | null;
  onLoadUrls: (params: At3dViewerUrlParams) => void;
  onLocalFiles: (files: File[]) => void;
  onClearAsset: () => void;
  onSelectClip: (clipIndex: number) => void;
  onTogglePaused: () => void;
  onSpeedChange: (speed: number) => void;
  onToggleOrbitLight: () => void;
  onToggleReversedTsx: () => void;
};

const PANEL_STYLE: React.CSSProperties = {
  position: 'absolute',
  right: 12,
  top: 12,
  width: 348,
  maxHeight: 'calc(100vh - 24px)',
  overflowY: 'auto',
  padding: '12px 14px',
  background: 'rgba(10, 14, 22, 0.92)',
  color: '#e6edf3',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: 12,
  lineHeight: 1.45,
  borderRadius: 6,
  border: '1px solid rgba(255,255,255,0.14)',
  zIndex: 120,
};

const WIDE_PANEL_STYLE: React.CSSProperties = {
  ...PANEL_STYLE,
  width: 540,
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

const INPUT_STYLE: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '5px 7px',
  borderRadius: 4,
  border: '1px solid rgba(255,255,255,0.18)',
  background: 'rgba(15, 23, 42, 0.9)',
  color: '#f8fafc',
  fontSize: 11,
  fontFamily: 'inherit',
};

const SPEEDS = [0.5, 1, 2];

const ViewerPanelBody = (props: At3dViewerControlsProps) => {
  const {
    urlParams,
    paused,
    speed,
    orbitLight,
    showReversedTsx,
    reversedTsx,
    status,
    error,
    onLoadUrls,
    onLocalFiles,
    onClearAsset,
    onSelectClip,
    onTogglePaused,
    onSpeedChange,
    onToggleOrbitLight,
    onToggleReversedTsx,
  } = props;

  const [glbInput, setGlbInput] = useState(urlParams.glbUrl);
  const [sceneInput, setSceneInput] = useState(urlParams.sceneUrl);
  const [modelInput, setModelInput] = useState(urlParams.modelUrl);
  const [showUrlForm, setShowUrlForm] = useState(
    Boolean(urlParams.glbUrl || urlParams.sceneUrl || urlParams.modelUrl),
  );
  const [dragActive, setDragActive] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setGlbInput(urlParams.glbUrl);
    setSceneInput(urlParams.sceneUrl);
    setModelInput(urlParams.modelUrl);
  }, [urlParams.glbUrl, urlParams.sceneUrl, urlParams.modelUrl]);

  // Allow dropping .glb / .json files anywhere on the viewer viewport.
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      setDragActive(true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (e.relatedTarget === null) {
        setDragActive(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      setDragActive(false);
      const list = e.dataTransfer?.files;
      if (list && list.length > 0) {
        onLocalFiles(Array.from(list));
      }
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [onLocalFiles]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files;
    if (list && list.length > 0) {
      onLocalFiles(Array.from(list));
    }
    e.target.value = '';
  };

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onLoadUrls({
      glbUrl: glbInput.trim(),
      sceneUrl: sceneInput.trim(),
      modelUrl: modelInput.trim(),
    });
  };

  const handleCopyTsx = () => {
    if (!reversedTsx || !navigator.clipboard) return;
    navigator.clipboard.writeText(reversedTsx).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const isGlbMode = status?.kind === 'glb';
  const canAnimate = isGlbMode || orbitLight;
  const rendererBadge =
    status?.kind === 'glb'
      ? '<At3dAnimatedModel>'
      : status?.kind === 'scene'
        ? '<At3dScene>'
        : 'Ready';

  return (
    <div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 8,
        }}
      >
        <strong>AT3D Scene &amp; GLB Viewer</strong>
        <span style={{ color: '#94a3b8', fontSize: 10 }}>{rendererBadge}</span>
      </div>

      {/* Multi-file picker + dropzone */}
      <div
        style={{
          padding: '8px 10px',
          marginBottom: 10,
          borderRadius: 5,
          border: dragActive
            ? '1px dashed #2dd4bf'
            : '1px dashed rgba(255,255,255,0.24)',
          background: dragActive
            ? 'rgba(15, 118, 110, 0.28)'
            : 'rgba(15, 23, 42, 0.55)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            marginBottom: 6,
          }}
        >
          <label
            style={{
              ...BTN_STYLE,
              display: 'inline-block',
              background: '#0f766e',
              borderColor: '#14b8a6',
              fontWeight: 600,
            }}
          >
            Open files…
            <input
              type="file"
              multiple
              accept=".glb,.json,model/gltf-binary,application/json"
              onChange={handleFileChange}
              style={{ display: 'none' }}
            />
          </label>

          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              onClick={() => setShowUrlForm((v) => !v)}
              style={{
                ...BTN_STYLE,
                background: showUrlForm ? '#334155' : '#1f2937',
              }}
            >
              {showUrlForm ? 'Hide URLs' : 'Load URL…'}
            </button>

            {status && (
              <button
                type="button"
                onClick={onClearAsset}
                style={{
                  ...BTN_STYLE,
                  color: '#cbd5e1',
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div style={{ color: '#94a3b8', fontSize: 10.5 }}>
          {dragActive
            ? 'Drop .glb or scene.json + .glb files to load'
            : 'Drop a .glb (animated/static) or select scene.json + model.json + .glb'}
        </div>
      </div>

      {/* Parameterized URL loader form */}
      {showUrlForm && (
        <form
          onSubmit={handleUrlSubmit}
          style={{
            padding: '8px 10px',
            marginBottom: 10,
            borderRadius: 5,
            background: 'rgba(15, 23, 42, 0.7)',
            border: '1px solid rgba(255,255,255,0.12)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 10, color: '#94a3b8' }}>GLB URL (?glb=)</span>
            <input
              type="text"
              value={glbInput}
              onChange={(e) => setGlbInput(e.target.value)}
              placeholder="/tri/triforce-animated.glb"
              style={INPUT_STYLE}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 10, color: '#94a3b8' }}>
              Scene JSON URL (?scene=, optional)
            </span>
            <input
              type="text"
              value={sceneInput}
              onChange={(e) => setSceneInput(e.target.value)}
              placeholder="/tri/scene.json"
              style={INPUT_STYLE}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 10, color: '#94a3b8' }}>
              Model JSON URL (?model=, optional)
            </span>
            <input
              type="text"
              value={modelInput}
              onChange={(e) => setModelInput(e.target.value)}
              placeholder="/tri/model.json"
              style={INPUT_STYLE}
            />
          </label>

          <button
            type="submit"
            style={{
              ...BTN_STYLE,
              background: '#2563eb',
              borderColor: '#3b82f6',
              fontWeight: 600,
            }}
          >
            Load from URL
          </button>
        </form>
      )}

      {/* Playback controls */}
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
          disabled={!canAnimate}
          style={{
            ...BTN_STYLE,
            flex: '0 0 72px',
            background: paused ? '#2563eb' : '#334155',
            borderColor: paused ? '#3b82f6' : 'rgba(255,255,255,0.2)',
            opacity: !canAnimate ? 0.45 : 1,
            cursor: !canAnimate ? 'not-allowed' : 'pointer',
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
                disabled={!canAnimate}
                onClick={() => onSpeedChange(s)}
                style={{
                  ...BTN_STYLE,
                  flex: 1,
                  background: active ? '#b45309' : '#1f2937',
                  borderColor: active ? '#f59e0b' : 'rgba(255,255,255,0.18)',
                  opacity: !canAnimate ? 0.45 : 1,
                  cursor: !canAnimate ? 'not-allowed' : 'pointer',
                }}
              >
                {s}×
              </button>
            );
          })}
        </div>
      </div>

      {/* Orbiting light + Reversed JSX inspector toggle */}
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

        {reversedTsx && (
          <button
            type="button"
            onClick={onToggleReversedTsx}
            style={{
              ...BTN_STYLE,
              background: showReversedTsx ? '#0f766e' : '#1f2937',
              borderColor: showReversedTsx ? '#14b8a6' : 'rgba(255,255,255,0.22)',
            }}
          >
            {showReversedTsx ? 'Hide Use.GPU JSX' : 'Show Use.GPU JSX'}
          </button>
        )}
      </div>

      {/* Clip selector when multiple clips exist */}
      {status?.kind === 'glb' && status.clipNames.length > 1 && (
        <div style={{ marginBottom: 10 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ color: '#94a3b8', fontSize: 11 }}>Clip:</span>
            <select
              value={status.activeClipIndex}
              onChange={(e) => onSelectClip(Number(e.target.value))}
              style={{ ...INPUT_STYLE, flex: 1 }}
            >
              {status.clipNames.map((name, idx) => (
                <option key={`${idx}:${name}`} value={idx}>
                  {name || `Clip ${idx}`}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {error && (
        <div style={{ color: '#f87171', marginBottom: 8, wordBreak: 'break-word' }}>
          Error: {error}
        </div>
      )}

      {/* Status readout */}
      <div
        style={{
          paddingTop: 8,
          borderTop: '1px solid rgba(255,255,255,0.12)',
          color: '#cbd5e1',
        }}
      >
        {!status ? (
          <div style={{ color: '#94a3b8', fontSize: 11 }}>
            No asset loaded. Pick or drop files from{' '}
            <code style={{ color: '#5eead4' }}>~/r/scene/</code>, or pass{' '}
            <code style={{ color: '#5eead4' }}>?glb=...</code> /{' '}
            <code style={{ color: '#5eead4' }}>?scene=...&amp;glb=...</code> in the URL.
          </div>
        ) : status.kind === 'loading' ? (
          <div style={{ color: '#94a3b8' }}>Loading {status.label}…</div>
        ) : status.kind === 'scene' ? (
          <>
            <div>
              Scene: <strong>{status.sceneName}</strong>
            </div>
            <div style={{ color: '#94a3b8', fontSize: 11 }}>{status.sourceLabel}</div>
            <div>
              Entities: {status.entityCount} · Lights: {status.lightCount}
              {status.matchedModels > 0 ? ` · Models: ${status.matchedModels}` : ''}
              {status.missingModels > 0 ? (
                <span style={{ color: '#fbbf24' }}>
                  {' '}
                  · {status.missingModels} missing modelRef
                </span>
              ) : null}
              {status.issueCount > 0 ? ` · ${status.issueCount} issue(s)` : ''}
            </div>
          </>
        ) : (
          <>
            <div>
              Model: <strong>{status.label}</strong> ({status.nodeCount} node
              {status.nodeCount === 1 ? '' : 's'}, {status.primitiveCount} prim
              {status.primitiveCount === 1 ? '' : 's'})
            </div>
            {status.clipName ? (
              <div>
                Clip: <strong>{status.clipName}</strong> · {status.duration.toFixed(1)}s ·{' '}
                {status.nodeTrackCount} TRS / {status.materialTrackCount} PBR tracks
              </div>
            ) : (
              <div style={{ color: '#94a3b8' }}>Static GLB (0 animation clips)</div>
            )}
          </>
        )}
      </div>

      {/* Reversed Use.GPU JSX code inspector */}
      {showReversedTsx && reversedTsx && (
        <div
          style={{
            marginTop: 10,
            paddingTop: 8,
            borderTop: '1px solid rgba(255,255,255,0.14)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 6,
            }}
          >
            <span style={{ color: '#5eead4', fontSize: 11, fontWeight: 600 }}>
              Reversed Use.GPU Live Tree (&lt;Animate&gt; + &lt;Node&gt; + &lt;PBRMaterial&gt;)
            </span>
            <button type="button" onClick={handleCopyTsx} style={BTN_STYLE}>
              {copied ? 'Copied!' : 'Copy'}
            </button>
          </div>
          <pre
            style={{
              margin: 0,
              padding: 8,
              maxHeight: 320,
              overflow: 'auto',
              background: 'rgba(2, 6, 23, 0.9)',
              border: '1px solid rgba(255,255,255,0.12)',
              borderRadius: 4,
              fontSize: 10.5,
              lineHeight: 1.4,
              color: '#e2e8f0',
              whiteSpace: 'pre',
            }}
          >
            {reversedTsx}
          </pre>
        </div>
      )}
    </div>
  );
};

export const At3dViewerControls = (props: At3dViewerControlsProps) => {
  const target = props.container ?? document.querySelector('#use-gpu .canvas');
  if (!target) return null;

  const panelStyle =
    props.showReversedTsx && props.reversedTsx ? WIDE_PANEL_STYLE : PANEL_STYLE;

  return (
    <HTML container={target} style={panelStyle}>
      <ViewerPanelBody {...props} />
    </HTML>
  );
};
