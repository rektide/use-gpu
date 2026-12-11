import React, { useMemo, useState } from 'react';
import type { ExtractedAnimatedGlbScene } from '@use-gpu/at3d';
import { formatReversedUseGpuTsx } from '@use-gpu/at3d/inspect';

export type At3dReversedJsxDrawerProps = {
  scene: ExtractedAnimatedGlbScene;
  clipIndex: number;
};

const COPY_BTN_STYLE: React.CSSProperties = {
  padding: '6px 8px',
  borderRadius: 4,
  border: '1px solid rgba(255,255,255,0.2)',
  background: '#1f2937',
  color: '#f8fafc',
  cursor: 'pointer',
  fontSize: 11,
  fontFamily: 'inherit',
};

/**
 * Dynamically loaded inspector drawer for `/scene/at3d-viewer`.
 *
 * Bundled into its own async chunk (`at3d-jsx-inspector`) together with
 * `@use-gpu/at3d/inspect` so zero inspector bytes are downloaded, parsed, or
 * executed unless the user clicks "Show Use.GPU JSX".
 */
export const At3dReversedJsxDrawer = ({
  scene,
  clipIndex,
}: At3dReversedJsxDrawerProps) => {
  const [copied, setCopied] = useState(false);

  const reversedTsx = useMemo(
    () => formatReversedUseGpuTsx(scene, { clipIndex }),
    [scene, clipIndex],
  );

  const handleCopy = () => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(reversedTsx).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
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
        <button type="button" onClick={handleCopy} style={COPY_BTN_STYLE}>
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
  );
};

export default At3dReversedJsxDrawer;
