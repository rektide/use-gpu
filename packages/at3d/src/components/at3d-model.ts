/**
 * `<At3dModel>` — composable Use.GPU Live component that renders a binary
 * `.glb` payload (`Uint8Array | ArrayBuffer`) or URL via `@use-gpu/gltf`.
 *
 * Composes inside any Use.GPU `<Node>` or transform context.
 */

import type { LC, LiveElement } from '@use-gpu/live';
import type { GLTF } from '@use-gpu/gltf';

import { memo, use, useCallback, useOne } from '@use-gpu/live';
import { GLTFData, GLTFModel } from '@use-gpu/gltf';
import { toArrayBuffer } from '../source';

export type At3dModelProps = {
  /** Binary `.glb` payload (converted to an exact-length `ArrayBuffer` for `<GLTFData>`). */
  data?: Uint8Array | ArrayBuffer;
  /** URL to a `.glb` / `.gltf` asset (used when `data` is not supplied). */
  url?: string;
  /** Optional fallback element while loading. */
  fallback?: LiveElement;
  /** Whether to generate MikkTSpace tangents for normal-mapped primitives. */
  tangents?: boolean;
};

export const At3dModel: LC<At3dModelProps> = memo((props: At3dModelProps) => {
  const { data, url, fallback = null, tangents } = props;

  const buffer = useOne(
    () => (data instanceof Uint8Array ? toArrayBuffer(data) : data),
    data,
  );

  const renderModel = useCallback(
    (gltf: GLTF) => use(GLTFModel, { gltf, tangents }),
    [tangents],
  );

  if (!buffer && !url) return fallback;

  return use(GLTFData, {
    ...(buffer ? { data: buffer } : { url }),
    fallback,
    render: renderModel,
  });
}, 'At3dModel');
