import type { VectorLike, TypedArray } from '@use-gpu/core';

import { useMemo, useNoMemo, useOne, useNoOne } from '@use-gpu/live';
import { useRawSource, useNoRawSource } from '../hooks/useRawSource';
import { getFaceSegments, getFaceSegmentsConcave } from './segments';

export { getFaceSegments, getFaceSegmentsConcave } from './segments';
export type { FaceSegmentsData } from './segments';

export const useFaceSegmentsSource = (
  chunks: VectorLike,
) => {
  const {count, segments} = useOne(() => getFaceSegments({chunks}), chunks);

  // Bind as shader storage
  const s = useRawSource(segments, 'i16');
  return {count, segments: s};
};

export const useFaceSegmentsConcaveSource = (
  chunks: VectorLike,
  groups: VectorLike | null | undefined,
  positions: TypedArray,
  dims: number,
) => {
  const {count, indexed, indices} = useMemo(() => getFaceSegmentsConcave({chunks, groups, positions, dims}), [chunks, groups, positions, dims]);

  // Bind as shader storage
  const i = useRawSource(indices, 'u32');
  i.length = indexed;
  i.size[0] = indexed;

  return {count, indexed, indices: i};
};

export const useNoFaceSegments = useNoOne;
export const useNoFaceSegmentsConcave = useNoMemo;

export const useNoFaceSegmentsSource = () => {
  useNoOne();
  useNoRawSource();
};

export const useNoFaceSegmentsConcaveSource = () => {
  useNoMemo();
  useNoRawSource();
};
