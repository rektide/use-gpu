import type { VectorLike } from '@use-gpu/core';

import { useMemo } from '@use-gpu/live';
import { useRawSource } from '../hooks/useRawSource';
import { getLineSegments } from './segments';

export { getLineSegments } from './segments';
export type { LineSegmentsData } from './segments';

export const useLineSegmentsSource = ({
  chunks, groups, loops,
}: {
  chunks: VectorLike,
  groups?: VectorLike | null,
  loops?: boolean[] | boolean | null,
}) => {
  const {count, segments, slices} = useMemo(
    () =>getLineSegments({chunks, groups, loops}),
    [chunks, groups, loops]
  );

  // Bind as shader storage
  const s = useRawSource(segments, 'i8');
  const l = useRawSource(slices, 'u32');

  return {count, segments: s, slices: l};
};
