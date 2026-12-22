import type { TypedArray, VectorLike } from "@use-gpu/core";
import {
  accumulateChunks,
  alignSizeTo,
  generateChunkAnchors,
  generateChunkArcs,
  generateChunkFaces,
  generateChunkSegments,
  generateConcaveIndices,
} from "@use-gpu/core";
import {
  ARC_ANCHORS_SCHEMA,
  ARC_SEGMENTS_SCHEMA,
  ARROW_SEGMENTS_SCHEMA,
  FACE_SEGMENTS_SCHEMA,
  LINE_SEGMENTS_SCHEMA,
} from "./schemas";

export type SegmentsInfo = {
  positions: TypedArray;
  dims: number;
  chunks: number[] | TypedArray;
  groups: number[] | TypedArray | null;
  loops: boolean[] | boolean;
  starts: boolean[] | boolean;
  ends: boolean[] | boolean;
};

export type SegmentDecorator = (args: SegmentsInfo) => Record<string, any>;

export type LineSegmentsData = {
  count: number;
  segments: TypedArray;
  slices: TypedArray;
  unwelds: TypedArray;
};

export type ArcSegmentsData = {
  count: number;
  sparse: number;
  segments: TypedArray;
  trims: TypedArray;
  slices: TypedArray;
  unwelds: TypedArray;
};

export type ArrowSegmentsData = {
  count: number;
  sparse: number;
  segments: TypedArray;
  anchors: TypedArray;
  trims: TypedArray;
  slices: TypedArray;
  unwelds: TypedArray;
};

export type FaceSegmentsData = {
  count: number;
  segments: TypedArray;
  slices: TypedArray;
};

/** Make index data for line segments data */
export const getLineSegments = ({
  chunks,
  groups,
  loops,
}: {
  chunks: VectorLike;
  groups?: VectorLike | null;
  loops?: boolean[] | boolean | null;
}) => {
  const count = accumulateChunks(chunks, loops);

  const segments = new Int8Array(alignSizeTo(count, 4));
  const slices = new Uint32Array(groups?.length ?? chunks.length);
  const unwelds = loops ? new Uint32Array(count) : undefined;

  generateChunkSegments(segments, slices, unwelds, chunks, groups, loops);

  return { count, segments, slices, unwelds, schema: LINE_SEGMENTS_SCHEMA };
};

/** Make index data for arc segments/trim data */
export const getArcSegments = ({
  chunks,
  groups,
  loops,
}: {
  chunks: VectorLike;
  groups?: VectorLike | null;
  loops?: boolean[] | boolean | null;
}) => {
  const count = accumulateChunks(chunks);

  const segments = new Int8Array(alignSizeTo(count, 4));
  const slices = new Uint32Array(groups?.length ?? chunks.length);
  const unwelds = loops ? new Uint32Array(count, 2) : undefined;
  const anchors = new Uint32Array(count * 2);
  const trims = new Uint32Array(count * 2);

  generateChunkSegments(segments, slices, unwelds, chunks, groups, loops);
  const sparse = generateChunkArcs(anchors, trims, chunks, loops);

  return {
    count,
    sparse,
    //segments, //unused
    anchors,
    trims,
    slices,
    unwelds,
    schema: { ...ARC_SEGMENTS_SCHEMA, ...ARC_ANCHORS_SCHEMA },
  };
};

/** Make index data for arrow segments/anchor/trim data */
export const getArrowSegments = ({
  chunks,
  groups,
  loops,
  starts,
  ends,
}: {
  chunks: VectorLike;
  groups?: VectorLike | null;
  loops?: boolean[] | boolean | null;
  starts?: boolean[] | boolean | null;
  ends?: boolean[] | boolean | null;
}) => {
  const count = accumulateChunks(chunks, loops);

  const hasTrim = starts || ends;

  const segments = new Int8Array(alignSizeTo(count, 4));
  const slices = new Uint32Array(groups?.length ?? chunks.length);
  const unwelds = loops ? new Uint32Array(count, 2) : undefined;
  const anchors = hasTrim ? new Uint32Array(count * (starts && ends ? 4 : 2)) : undefined;
  const trims = hasTrim ? new Uint32Array(count * 4) : undefined;

  generateChunkSegments(segments, slices, unwelds, chunks, groups, loops, starts, ends);
  const sparse =
    anchors && trims
      ? generateChunkAnchors(anchors, trims, chunks, loops, starts, ends)
      : undefined;

  return {
    count,
    sparse,
    segments,
    anchors,
    trims,
    slices,
    unwelds,
    schema: ARROW_SEGMENTS_SCHEMA,
  };
};

export const getFaceSegments = ({
  chunks,
  groups,
}: {
  chunks: VectorLike;
  groups?: VectorLike | null;
}) => {
  const count = accumulateChunks(chunks);

  const segments = new Int16Array(alignSizeTo(count, 2));
  const slices = new Uint32Array(groups?.length ?? chunks.length);

  generateChunkFaces(segments, slices, chunks, groups);

  return { count, segments, slices, schema: FACE_SEGMENTS_SCHEMA };
};

export const getFaceSegmentsConcave = ({
  chunks,
  groups,
  positions,
  dims,
}: {
  chunks: VectorLike;
  groups?: VectorLike | null;
  positions: TypedArray;
  dims: number;
}) => {
  const count = accumulateChunks(chunks);

  const indices = new Uint32Array(count * 4);
  const slices = new Uint32Array(groups?.length ?? chunks.length);

  const indexed = generateConcaveIndices(indices, slices, chunks, groups, positions, dims);

  return { count, indexed, indices, slices, schema: FACE_SEGMENTS_SCHEMA };
};
