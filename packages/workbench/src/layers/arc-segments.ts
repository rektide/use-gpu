import type { VectorLike } from '@use-gpu/core';

import { useMemo } from '@use-gpu/live';
import { useRawSource } from '../hooks/useRawSource';
import { getArcSegments } from './segments';

export { getArcSegments } from './segments';
export type { ArcSegmentsData } from './segments';

export const useArcSegmentsSource = (
  chunks: VectorLike,
  groups?: VectorLike | null,
  loops?: boolean[] | boolean | null,
) => {
  const {count, sparse, anchors, trims, slices} = useMemo(
    () => getArcSegments({chunks, groups, loops}),
    [chunks, groups, loops]
  );

  // Bind as shader storage
  const a = useRawSource(anchors, 'vec4<u32>');
  const t = useRawSource(trims, 'vec4<u32>');

  a.length = sparse || 0;
  a.size[0] = sparse || 0;

  return {
    count,
    sparse,
    slices,
    anchors: a,
    trims: t,
  };
}
