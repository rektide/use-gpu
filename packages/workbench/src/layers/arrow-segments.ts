import type { VectorLike } from '@use-gpu/core';

import { useMemo } from '@use-gpu/live';
import { useRawSource, useNoRawSource } from '../hooks/useRawSource';
import { getArrowSegments } from './segments';

export { getArrowSegments } from './segments';
export type { ArrowSegmentsData } from './segments';

export const useArrowSegmentsSource = (
  chunks: VectorLike,
  groups?: VectorLike | null,
  loops?: boolean[] | boolean | null,
  starts?: boolean[] | boolean | null,
  ends?: boolean[] | boolean | null,
) => {
  const {count, sparse, segments, anchors, trims, slices} = useMemo(
    () => getArrowSegments({chunks, groups, loops, starts, ends}),
    [chunks, groups, loops, starts, ends]
  );

  // Bind as shader storage
  const s = useRawSource(segments, 'i8');
  const a = anchors ? useRawSource(anchors, 'vec4<u32>') : (useNoRawSource(), undefined);
  const t = trims ? useRawSource(trims, 'vec4<u32>') : (useNoRawSource(), undefined);

  if (a) {
    a.length = sparse || 0;
    a.size[0] = sparse || 0;
  }

  return {
    count,
    sparse,
    slices,
    segments: s,
    anchors: a,
    trims: t,
  };
}
