import type { LiveComponent, LiveElement } from '@use-gpu/live';
import type { ArrowFunction, FromSchema, TypedArray, StorageSource, LambdaSource, DataSchema, DataField, DataBounds, VectorLike, UniformType } from '@use-gpu/core';

import { useOne, useMemo, useRenderProp } from '@use-gpu/live';
import {
  toCPUDims,
  isUniformArrayType,
  isTypedArray,
  getUniformDims,

  copyRecursiveNumberArray,
  offsetNumberArray,
  getBoundingBox,
  toDataBounds,

  normalizeSchema,
  allocateSchema,
  schemaToEmitters,

  generateChunkSlices,
} from '@use-gpu/core';
import { seq } from '@use-gpu/math';
import { QueueReconciler, useAnimationFrame, useNoAnimationFrame, useBufferedSize, useInspectable } from '@use-gpu/frame';
import { sizeToChunkCounts, toChunkCounts, toVertexCount } from '@use-gpu/parse';

import { useAggregator } from '../hooks/useAggregator';

const {signal} = QueueReconciler;
const NO_TENSOR: number[] = [];

type BooleanList = boolean | boolean[] | ((i: number) => boolean);

export type SegmentsInfo = {
  positions: TypedArray,
  dims: number,
  chunks: number[] | TypedArray,
  groups: number[] | TypedArray | null,
  loops: boolean[] | boolean,
  starts: boolean[] | boolean,
  ends: boolean[] | boolean,
};

export type SegmentDecorator = (args: SegmentsInfo) => Record<string, any>;

export type DataProps<S extends DataSchema> = {
  /** WGSL schema of input data + accessors */
  schema: S,
  /** Input data, array of structs of values/arrays, or 1 struct, if data is not virtualized */
  data?: Record<string, any> | (Record<string, any>)[],
  /** Input data accessors, if data is virtualized */
  virtual?: Record<string, (i: number) => any>,
  /** Input length, if data is virtualized */
  count?: number,
  /** Input items to skip */
  skip?: number,
  /** Input version, if data is virtualized. Controls re-upload if set. */
  version?: number,
  /** Resample data on every animation frame. */
  live?: boolean,
  /** Data will never change */
  immutable?: boolean,

  /** Global flag or per item `isLoop` accessor */
  loop?: BooleanList,
  /** Global flag or per item `hasStart` accessor */
  start?: BooleanList,
  /** Global flag or per item `hasEnd` accessor */
  end?: BooleanList,

  /** Segment decorator(s) */
  segments?: SegmentDecorator,
  /** Segments from tensor dimensions */
  tensor?: number[],
  
  /** Exclude schema fields from result even if used for counting */
  exclude?: string[],

  /** Receive 1 source per field, in virtual struct-of-array format. Leave empty to yeet sources instead. */
  render?: (sources: FromSchema<S, StorageSource | LambdaSource>) => LiveElement,
  children?: (sources: FromSchema<S, StorageSource | LambdaSource>) => LiveElement,
};

const NO_BOUNDS = {center: [], radius: 0, min: [], max: []} as DataBounds;

/** Aggregate array-of-structs with fields `T | T[] | T[][]` into grouped storage sources. */
export const Data: LiveComponent<DataProps<DataSchema>> = <S extends DataSchema>(props: DataProps<S>) => {
  const {
    skip = 0,
    count,
    version,
    data: propData,
    schema: propSchema,
    virtual,
    loop,
    start,
    end,
    segments,
    tensor,
    live = false,
    immutable = false,
  } = props;

  const schema = useOne(() => normalizeSchema(propSchema), propSchema);
  const data: Record<string, any>[] | null = propData ? Array.isArray(propData) ? propData : [propData] : null;
  const itemCount = Math.max(0, count ?? ((data?.length || 0) - skip));

  const inspect = useInspectable();

  if (itemCount === 0) return null;

  const keys = useMemo(
    () => Object.keys(schema).filter(k => virtual?.[k] ?? data?.[0][schema[k].prop ?? k] != null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schema, propData, virtual]
  );

  if (keys.length === 0) return null;
  
  const dataMemoKey = useMemo(
    () => Math.random(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      skip, itemCount,
      live ? NaN : virtual ? (version ?? NaN) : null,
      propData, virtual,
      ...(tensor ?? NO_TENSOR)
    ]
  );

  // Identify an array and index field (if any)
  const [countKey, indexedKey, isArray, isIndexed] = useMemo(() => {
    const countKey = keys.find(k => isUniformArrayType(schema[k].format as any));
    const indexedKey = keys.find(k => schema[k].index);

    const isArray = !!countKey;
    const isIndexed = !!indexedKey;

    return [countKey ?? keys[0], indexedKey, isArray, isIndexed];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema, ...keys]);

  // Resolve segment flags
  const [loops, starts, ends] = useMemo(() => {
    const loops  = resolveSegmentFlag(itemCount, loop, skip);
    const starts = resolveSegmentFlag(itemCount, start, skip);
    const ends   = resolveSegmentFlag(itemCount, end, skip);

    return [loops, starts, ends];
  }, [itemCount, loop, start, end, skip]);

  // Resolve chunk/group counts
  const [chunks, groups, vertexCount, indexCount] = useMemo(() => {
    let chunks = null;
    let groups = null;
    let vertexCount = itemCount;
    let indexCount = itemCount;

    if (isArray) {
      if (tensor) {
        [chunks, groups] = sizeToChunkCounts(tensor);
        indexCount = vertexCount = tensor.reduce((a, b) => a * b, 1);
      }
      else if (segments) {
        [vertexCount, chunks, groups] = getMultiChunkCount(schema, countKey, itemCount, data, virtual, skip);
        if (indexedKey) [indexCount, chunks, groups] = getMultiChunkCount(schema, indexedKey, itemCount, data, virtual, skip);
      }
      else {
        [vertexCount, chunks] = getChunkCount(schema, countKey, itemCount, data, virtual, skip);
        if (indexedKey) [indexCount, chunks] = getChunkCount(schema, indexedKey, itemCount, data, virtual, skip);
      }
    }

    return [chunks, groups, vertexCount, indexedKey ? indexCount : vertexCount];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema, segments, countKey, indexedKey, isArray, dataMemoKey]);

  const allocItems = useBufferedSize(itemCount);
  const allocVertices = useBufferedSize(vertexCount);
  const allocIndices = useBufferedSize(indexCount);

  // Check for fast path of single item TypedArrays
  const isSingleTypedData = itemCount === 1 && !virtual && data && keys.every(k => isTypedArray(data[0][schema[k].prop ?? k]));

  // Make arrays for merged attributes
  const {fields, attributes, archetype} = useMemo(
    () => allocateSchema(
      schema,
      allocItems,
      allocVertices,
      allocIndices,
      isSingleTypedData ? data[0] : undefined,
      (key: string) => keys.includes(key),
    ),
    // Skip `data` as it's assigned in-place below
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schema, keys, allocItems, allocVertices, allocIndices, isSingleTypedData],
  );

  // Blit all data into merged arrays if stale
  useMemo(() => {
    // Fast path for single item TypedArrays
    if (isSingleTypedData) {
      for (const k in fields) {
        const {dims, prop = k} = fields[k];
        attributes[k] = fields[k].array = data[0][prop];
      }
    }

    // Get index offsets for chunks
    const offsets: number[] = [0];
    if (isIndexed) {
      const {dims, prop = countKey} = fields[countKey];
      const dimsIn = toCPUDims(dims);

      let last = 0;

      const accessor = virtual?.[countKey];
      if (accessor || data) {
        for (let i = 0; i < itemCount; ++i) {
          const from = accessor ? accessor(i + skip) : data ? data[i + skip][prop] : 0;
          const length = from.length / dimsIn;
          last += length;
          offsets.push(last);
        }
      }
    }

    // Blit data
    for (const k in fields) {
      const accessor = virtual?.[k];
      if (!accessor && !data) continue;

      const {js} = schema[k];
      const {array, dims, depth, prop = k} = fields[k];

      if (js) {
        (array as any).length = 0;
        for (let i = 0; i < itemCount; ++i) {
          const from = accessor ? accessor(i + skip) : data ? data[i + skip][prop] : 0;
          (array as any).push(...from);
        }
        continue;
      }

      const indexed = schema[k].index;

      // Keep CPU-only layout, as useAggregator will widen for us
      const dimsIn = toCPUDims(dims);

      let base = 0;
      let offset = 0;

      for (let i = 0; i < itemCount; ++i) {
        const from = accessor ? accessor(i + skip) : data ? data[i + skip][prop] : 0;
        offset += copyRecursiveNumberArray(from, array, dimsIn, dimsIn, depth, offset, 1);

        if (indexed) offsetNumberArray(array, array, offsets[i] || 0, dimsIn, dimsIn, base, base, offset - base);
        base = offset;
      }
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    schema,
    fields,
    isSingleTypedData,
    dataMemoKey,
  ]);

  // Get emitters for data + segment data
  const [mergedSchema, emitters, total, indexed, slices] = useMemo(() => {
    if (!isArray || !segments) {
      let slices = undefined;
      if (chunks) {
        slices = [];
        generateChunkSlices(slices, chunks, groups);
      }
      return [schema, schemaToEmitters(schema, attributes), vertexCount, indexCount, slices];
    }

    const {array, dims} = fields[countKey];

    const segmentData = segments({
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        chunks: chunks!,
        groups: groups,
        positions: array,
        dims: toCPUDims(dims),
        loops,
        starts,
        ends,
    });

    const {count: total, indexed, schema: segmentSchema, ...rest} = segmentData;
    for (const k in rest) if (attributes[k]) throw new Error(`Attribute name '${k}' reserved for segment data.`);

    const mergedSchema = {...schema, ...segmentSchema};
    const emitters = schemaToEmitters(mergedSchema, {...attributes, ...rest});

    return [mergedSchema, emitters, total, indexed, segmentData.slices];
  }, [schema, fields, countKey, attributes, segments, chunks, groups, loops, starts, ends, isArray, vertexCount, indexCount]);

  // Make aggregate chunk
  const items = useMemo(() => [{
    count: total,
    indexed,
    instanced: itemCount,
    slices,
    archetype,
    attributes: emitters,
  }], [total, indexed, itemCount, slices, archetype, emitters]);

  // Aggregate into struct buffers by access policy
  const {sources} = useAggregator(mergedSchema, items);

  useMemo(() => {
    // Tag output with tensor size
    if (tensor) for (const k in sources) (sources as any)[k].size = tensor;
    for (const k in sources) console.log(k, (sources as any)[k].length);

    // Tag positions with bounds
    if (!fields.positions) return;

    const {array, dims} = fields.positions;
    const bounds = toDataBounds(getBoundingBox(array, toCPUDims(dims)));

    if ('positions' in sources && bounds != null) (sources.positions as any).bounds = bounds;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields, items, sources, indexed, total, ...(tensor ?? NO_TENSOR)]);

  if (live) useAnimationFrame();
  else useNoAnimationFrame();

  inspect({ data: { schema, virtual, data: propData, items, sources }});

  const trigger = useOne(() => signal(), immutable ? null : items);

  const view = useRenderProp(props, sources as any);
  return immutable ? view : [trigger, view];
};

// Resolve loop/start/end flags into array
export const resolveSegmentFlag = (
  count: number,
  flag?: BooleanList,
  skip: number = 0
): boolean | boolean[] => {
  if (typeof flag === 'function') {
    const flags = [];
    for (let i = 0; i < count; ++i) flags.push((flag as ArrowFunction)(i + skip));
    return flags;
  }
  if (Array.isArray(flag)) {
    if (skip) return flag.slice(skip, skip + count);
    else if (flag.length > count) return flag.slice(0, count);
    return flag;
  }
  return !!flag;
};

// Get list of inner ragged chunk lengths plus outer ragged groupings
export const getMultiChunkCount = (
  schema: Record<string, DataField>,
  key: string,
  itemCount: number,
  data?: Record<string, any>[] | null,
  virtual?: Record<string, (i: number) => any>,
  skip: number = 0
): [number, VectorLike, VectorLike | null] => {
  const {format, prop = key} = schema[key];
  const accessor = virtual?.[key];

  const f = format as UniformType;
  const dims = getUniformDims(f);

  const get = (accessor
    ? (i: number) => accessor(i)
    : data ? (i: number) => data[i][prop] : () => 0
  );

  const chunks = [];
  const groups = [];

  for (let i = 0; i < itemCount; ++i) {
    const [c, g] = toChunkCounts(get(i + skip), dims);
    chunks.push(...c);
    if (g) groups.push(...g)
    else groups.push(c.length);
  }

  const count = chunks.reduce((a, b) => a + b, 0);
  return [count, chunks, groups];
};

// Get total vertex/chunks count
export const getChunkCount = (
  schema: Record<string, DataField>,
  key: string,
  itemCount: number,
  data?: Record<string, any>[] | null,
  virtual?: Record<string, (i: number) => any>,
  skip: number = 0
) => {
  const {format, prop} = schema[key];
  const accessor = virtual?.[key];

  const f = format as UniformType;
  const dims = toCPUDims(getUniformDims(f));

  const get = (accessor
    ? (i: number) => accessor(i)
    : data ? (i: number) => data[i][prop ?? key] : () => 0
  );

  const chunks = [];

  let total = 0;
  for (let i = 0; i < itemCount; ++i) {
    const count = toVertexCount(get(i + skip), dims);
    chunks.push(count);
  }
  
  const count = chunks.reduce((a, b) => a + b, 0);
  return [count, chunks];
};
