import type { LiveComponent, LiveElement } from '@use-gpu/live';
import type { ArrowFunction, FromSchema, TypedArray, StorageSource, LambdaSource, DataSchema, DataField, DataBounds, VectorLike, UniformType } from '@use-gpu/core';

import { useOne, useMemo, useRenderProp, useRef } from '@use-gpu/live';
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
} from '@use-gpu/core';
import { QueueReconciler, useAnimationFrame, useNoAnimationFrame, useBufferedSize, useInspectable } from '@use-gpu/frame';

import { resolveSegmentFlag, getMultiChunkCount, getChunkCount } from './data';

const {signal} = QueueReconciler;
const NO_TENSOR: number[] = [];

export type TransitionType = 'value' | 'opacity' | 'zero';
export type ItemKey = string | number;

export type AnimatedDataProps<S extends DataSchema> = {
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

  /** Generate transition data for attributes */
  transition?: Record<string, TransitionType>,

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

  /** Receive 1 source per field, in virtual struct-of-array format. Leave empty to yeet sources instead. */
  render?: (sources: FromSchema<S, StorageSource | LambdaSource>) => LiveElement,
  children?: (sources: FromSchema<S, StorageSource | LambdaSource>) => LiveElement,
};

/** Aggregate array-of-structs with fields `T | T[] | T[][]` into grouped storage sources. */
export const AnimatedData: LiveComponent<AnimatedDataProps<DataSchema>> = <S extends DataSchema>(props: AnimatedDataProps<S>) => {
  const {
    skip = 0,
    count,
    version,
    data: propData,
    schema: propSchema,
    virtual,
    transition,
    loop,
    start,
    end,
    segments,
    tensor,
  } = props;

  const schema = useOne(() => normalizeSchema(propSchema), propSchema);
  const data: Record<string, any>[] | null = propData ? Array.isArray(propData) ? propData : [propData] : null;
  const itemCount = Math.max(0, count ?? ((data?.length || 0) - skip));
  
  const inspect = useInspectable();

  const keys = useMemo(
    () => Object.keys(schema).filter(k => virtual?.[k] ?? data?.[0][schema[k].prop ?? k] != null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schema, propData, virtual]
  );

  const dataMemoKey = useMemo(
    () => Math.random(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      skip, itemCount,
      virtual ? (version ?? NaN) : null,
      propData, virtual,
      ...(tensor ?? NO_TENSOR)
    ]
  );

  // Identify an array and index field (if any)
  const [countKey, isArray, isIndexed, isJS] = useMemo(() => {
    const countKey = keys.find(k => isUniformArrayType(schema[k].format as any));
    const indexedKey = keys.find(k => schema[k].index && transition[k]);
    const jsKey = keys.find(k => schema[k].js && transition[k]);

    const isArray = !!countKey;
    const isIndexed = !!indexedKey;
    const isJS = !!jsKey;
    
    return [countKey ?? keys[0], isArray, isIndexed];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema, transition, ...keys]);

  if (isIndexed) throw new Error("<AnimatedData> Cannot animate indexed data");
  if (isJS) throw new Error("<AnimatedData> Cannot animate JS-only data");

  // Make transition schema
  const transitionSchema = useMemo(() => {
    const transitionSchema = {
      enterExit: {format: isArray ? 'array<i8>' : 'i8'},
    };

    for (const k in transition) {
      const {format} = schema[k];
      transitionSchema[k + 'To'] = schema[k];
      transitionSchema[k + 'From'] = {format};
    }

    console.log({transition, transitionSchema});
    
    return transitionSchema;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema, transition, isArray, ...keys]);

  // Resolve segment flags
  //const [loops, starts, ends] = useMemo(() => {
  //  const loops  = resolveSegmentFlag(itemCount, loop, skip);
  //  const starts = resolveSegmentFlag(itemCount, start, skip);
  //  const ends   = resolveSegmentFlag(itemCount, end, skip);
  //
  //  return [loops, starts, ends];
  //}, [itemCount, loop, start, end, skip]);

  // Resolve chunk/group counts
  const [chunks, groups, vertexCount] = useMemo(() => {
    let chunks = null;
    let groups = null;
    let vertexCount = itemCount;

    if (isArray) {
      if (tensor) {
        [chunks, groups] = sizeToChunkCounts(tensor);
        vertexCount = tensor.reduce((a, b) => a * b, 1);
      }
      else if (segments) {
        [vertexCount, chunks, groups] = getMultiChunkCount(schema, countKey, itemCount, data, virtual, skip);
      }
      else {
        [vertexCount, chunks] = getChunkCount(schema, countKey, itemCount, data, virtual, skip);
      }
    }

    return [chunks, groups, vertexCount];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema, segments, countKey, isArray, dataMemoKey]);

  // Keep last data state
  const placementByKey = useMemo(() => new Map<ItemKey, number>(), [schema, transition]);
  const itemChunksByKey = useMemo(() => new Map<ItemKey, number[] | null>(), [schema, transition]);

  // Reconcile data and chunk/group mapping
  const [resolvedChunks, resolvedGroups, resolvedVertexCount, resolvedItemCount, enterExit, dataMappingFrom, dataMappingTo] = useMemo(() => {

    let resolvedItemCount = 0;
    let resolvedVertexCount = 0;
    const resolvedChunks = chunks ? [] : null;
    const resolvedGroups = groups ? [] : null;

    const dataMappingFrom = [];
    const dataMappingTo = [];
    const enterExit = [];

    const pendingKeys = new Set(placementByKey.keys());

    const enter = (to: number) => {
      enterExit.push(1);
      dataMappingTo.push(to);
      dataMappingFrom.push(null);
    };

    const update = (to: number, from: number) => {
      enterExit.push(0);
      dataMappingTo.push(to);
      dataMappingFrom.push(from);
    };

    const exit = (from: number) => {
      enterExit.push(-1);
      dataMappingTo.push(null);
      dataMappingFrom.push(from);
    };
  
    const iterateChunks = (
      chunks: number[],
      fn: (index: number) => void,
    ) => {
      let vertexIndex = 0;

      const groupCount = chunks.length;
      if (resolvedGroups) resolvedGroups.push(groupCount);

      for (let g = 0; g < groupCount; ++g) {
        const chunkCount = chunks[g];
        if (resolvedChunks) resolvedChunks.push(chunkCount);

        for (let c = 0; c < chunkCount; ++c) {
          fn(vertexIndex++);
        }
      }
    }

    const reconcileChunks = (
      chunks: number[],
      lastChunks: number[],
      fn: (index: number, lastIndex: number) => void,
    ) => {
      let chunkIndex = 0;
      let lastChunkIndex = 0;

      const groupCount = chunks.length;
      const lastGroupCount = lastChunks.length;
      const maxGroupCount = Math.max(groupCount, lastGroupCount);

      if (resolvedGroups) resolvedGroups.push(maxGroupCount);

      for (let g = 0; g < maxGroupCount; ++g) {
        const chunkCount = g < groupCount ? chunks[g] : 0;
        const lastChunkCount = g < lastGroupCount ? lastChunks[g] : 0;
        const maxChunkCount = Math.max(chunkCount, lastChunkCount);

        if (resolvedChunks) resolvedChunks.push(maxChunkCount);

        for (let c = 0; c < maxChunkCount; ++c) {
          const ci = c < chunkCount ? chunkIndex++ : null;
          const lci = c < lastChunkCount ? lastChunkIndex++ : null;
          fn(ci, lci);
        }
      }
    }

    const keyAccessor = virtual?.key;
    const keysAccessor = virtual?.keys;

    let chunkIndex = 0;
    let dataIndex = 0;
    for (let i = 0; i < itemCount; ++i) {
      const key = keyAccessor ? keyAccessor(i + skip) : data ? data[i + skip].key : null;
      const keys = keysAccessor ? keysAccessor(i + skip) : data ? data[i + skip].keys : null;

      if (key == null && keys == null) throw new Error(`<AnimatedData> Missing key(s) for item ${i + skip}`);

      if (keys) {
      }
      else {
        const placement = enterExit.length;
        const baseIndex = dataIndex;

        const lastPlacement = placementByKey.get(key);
        pendingKeys.delete(key);

        if (chunks) {
          const itemChunks = groups ? chunks.slice(chunkIndex, chunkIndex + groups[i]) : [chunks[i]];
          chunkIndex += itemChunks.reduce((a, b) => a + b, 0);

          const lastItemChunks = itemChunksByKey.get(key);
          if (lastPlacement != null) {
            reconcileChunks(itemChunks, lastItemChunks, (index, lastIndex) => {
              if (index != null) {
                if (lastIndex == null) enter(baseIndex + index);
                else update(baseIndex + index, lastPlacement + lastIndex);

                dataIndex++;
              }
              else if (lastIndex != null) exit(lastPlacement + lastIndex);
              resolvedVertexCount++;
            });
          }
          else {
            iterateChunks(itemChunks, (index) => {
              enter(baseIndex + index);
              dataIndex++;
              resolvedVertexCount++;
            });
          }
        
          itemChunksByKey.set(key, itemChunks);
        }
        else {
          if (lastPlacement == null) {
            enter(baseIndex);
          }
          else {
            update(baseIndex, lastPlacement);
          }
          resolvedVertexCount++;
          dataIndex++;
        }

        placementByKey.set(key, placement);
      }
      resolvedItemCount++;
    }

    for (const key of pendingKeys.values()) {
      const lastPlacement = placementByKey.get(key);
      
      if (lastPlacement != null) {
        const lastItemChunks = itemChunksByKey.get(key);
        if (lastItemChunks) {
          iterateChunks(lastItemChunks, (index) => {
            exit(lastPlacement + index);
            resolvedVertexCount++;
          });
          itemChunksByKey.delete(key);
        }
        else {
          exit(lastPlacement);
          resolvedVertexCount++;
        }
      }

      placementByKey.delete(key);
      resolvedItemCount++;
    }
    
    return [resolvedChunks, resolvedGroups, resolvedVertexCount, resolvedItemCount, enterExit, dataMappingFrom, dataMappingTo];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transitionSchema, placementByKey, itemChunksByKey, dataMemoKey]);

  console.log({resolvedChunks, resolvedGroups, resolvedVertexCount, resolvedItemCount, enterExit, dataMappingFrom, dataMappingTo})

  // Make arrays for merged attributes
  const {fields, attributes, archetype} = useMemo(
    () => allocateSchema(
      transitionSchema,
      resolvedItemCount,
      resolvedVertexCount,
      0,
      undefined,
    ),
    // Reallocate on data change to double buffer values
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enterExit, dataMappingFrom, dataMappingTo],
  );

  // Update attributes data from last attributes
  const lastAttributesRef = useRef(attributes);
  useMemo(() => {
    const {current: lastAttributes} = lastAttributesRef;

    // Arrange enter/update/exit
    const n = enterExit.length;
    const {array} = fields.enterExit;
    for (let i = 0; i < n; ++i) {
      array[i] = enterExit[i];
    }

    for (const k in transition) if (schema[k]) {
      const accessor = virtual?.[k];
      if (!accessor && !data) continue;

      const {dims, depth, prop} = fields[k + 'To'];
      const t = transition[k];

      // Keep CPU-only layout, as useAggregator will widen for us
      const dimsIn = toCPUDims(dims);

      const lastTo = lastAttributes[k + 'To'];
      const lastFrom = lastAttributes[k + 'From'];
      const currentTo = attributes[k + 'To'];
      const currentFrom = attributes[k + 'From'];

      // Flatten current data into current From buffer (temporary)
      {
        let base = 0;
        for (let i = 0; i < itemCount; ++i) {
          const from = accessor ? accessor(i + skip) : data ? data[i + skip][prop] : 0;
          base += copyRecursiveNumberArray(from, currentFrom, dimsIn, dimsIn, depth, base, 1);
        }
      }
      
      // Re-arrange current data from (temporary) current From to current To
      {

        let base = 0;
        for (let i = 0; i < n; ++i) {
          const toIndex = dataMappingTo[i];

          if (toIndex != null) {
            // Enter or Update
            for (let i = 0; i < dimsIn; ++i) currentTo[base + i] = currentFrom[toIndex + i];
          }

          base += dimsIn;
        }
      }

      // Copy old data from last From/To to current From
      {
        let base = 0;
        for (let i = 0; i < n; ++i) {
          const fromIndex = dataMappingFrom[i];

          if (fromIndex != null) {
            // Update or Exit
            // TODO: lerp lastFrom/lastTo
            for (let i = 0; i < dimsIn; ++i) currentFrom[base + i] = lastTo[fromIndex + i];
          }

          base += dimsIn;
        }
      }
      
      // Set target for enter/exit
      {
        let base = 0;

        if (t === 'value') {
          for (let i = 0; i < n; ++i) {
            const fromIndex = dataMappingFrom[i];
            const toIndex = dataMappingTo[i];

            if (fromIndex == null && toIndex != null) {
              for (let i = 0; i < dimsIn; ++i) currentFrom[base + i] = currentTo[fromIndex + i];
            }
            else if (fromIndex != null && toIndex == null) {
              for (let i = 0; i < dimsIn; ++i) currentTo[base + i] = currentFrom[fromIndex + i];
            }
            base += dimsIn;
          }
        }

        else if (t === 'opacity') {
          for (let i = 0; i < n; ++i) {
            const fromIndex = dataMappingFrom[i];
            const toIndex = dataMappingTo[i];

            if (fromIndex == null && toIndex != null) {
              for (let i = 0; i < dimsIn; ++i) currentFrom[base + i] = i < 3 ? currentTo[fromIndex + i] : 0;
            }
            else if (fromIndex != null && toIndex == null) {
              for (let i = 0; i < dimsIn; ++i) currentTo[base + i] = i < 3 ? currentFrom[fromIndex + i] : 0;
            }
            base += dimsIn;
          }
        }

        else if (t === 'zero') {
          for (let i = 0; i < n; ++i) {
            const fromIndex = dataMappingFrom[i];
            const toIndex = dataMappingTo[i];

            if (fromIndex == null && toIndex != null) {
              for (let i = 0; i < dimsIn; ++i) currentFrom[base + i] = 0;
            }
            else if (fromIndex != null && toIndex == null) {
              for (let i = 0; i < dimsIn; ++i) currentTo[base + i] = 0;
            }
            base += dimsIn;
          }
        }
      }
    }
    
    lastAttributesRef.current = attributes;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attributes]);

  console.log({fields, attributes, archetype});
  
  return null;
  
  /*

  // Blit all data into merged arrays if updated
  useMemo(() => {
    const {current: lastAttributes} = lastAttributesRef;

    const froms = {};
    const tos = {};
    for (const k in transition) {
      froms[k] = [lastattributes[k], attributes[k + 'From']];
      tos[k] = [attributes[k], attributes[k + 'From']];
    }
    
    // Blit new data
    {
      let base = 0;
      for (const k in fields) if (schema[k]) {
        const accessor = virtual?.[k];
        if (!accessor && !data) continue;

        const {array, dims, depth, prop = k} = fields[k];

        // Keep CPU-only layout, as useAggregator will widen for us
        const dimsIn = toCPUDims(dims);

        let base = 0;
        let offset = 0;

        for (let i = 0; i < itemCount; ++i) {
          const from = accessor ? accessor(i + skip) : data ? data[i + skip][prop] : 0;
          offset += copyRecursiveNumberArray(from, array, dimsIn, dimsIn, depth, offset, 1);
          base = offset;
        }
      }
    }

    // Calculate enter/exit state
    const keyAccessor = virtual?.key;
    const keysAccessor = virtual?.keys;

    const {array: enterExit} = fields.enterExit;    
    const seenKeys = new Set(keyMap.keys());

    const enter = (to: number) => {
      enterExit[to] = 1;

      for (const k in fields) if (schema[k]) {
        const {array, dims} = fields[k];
        const from = 

        const t = transition[k];
        if (t === 'value') {
          copyRawNumberArray(array, )
        }
      }
    };

    const update = (from: number, to: number) => {
      enterExit[to] = 0;
    };

    const exit = (from: number, to: number) => {
      enterExit[to] = -1;
    };

    for (let i = 0; i < itemCount; ++i) {
      const key = keyAccessor ? keyAccessor(i + skip) : data ? data[i + skip].key : null;
      const keys = keysAccessor ? keysAccessor(i + skip) : data ? data[i + skip].keys : null;

      if (key == null || keys == null) throw new Error(`<AnimatedData> Missing key(s) for item ${i + skip}`);

      if (isArray && keys) {
      }
      else if (isArray) {
      }
      else {
        const c = chunks?.[i] ?? 1;
        const lc = lastChunks?.[i] ?? 1;

        const from = keyMap.get(key);
        if (from == null) {
          for (let j = 0; j < c; ++j) enter(base++);
        }
        else {
          for (let j = 0; j < c; ++j) update(base++, from + Math.min(lc, j));
          seenKeys.delete(key);
        }
      }
    }
    for (let i = itemCount; i < resolvedItemCount; ++i) {
      exit(base++, i);
    }

    
  }, [
    // eslint-disable-next-line react-hooks/exhaustive-deps
    attributes,
  ]);
  
  */

  /*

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

    // Tag positions with bounds
    if (!fields.positions) return NO_BOUNDS;

    const {array, dims} = fields.positions;
    const bounds = toDataBounds(getBoundingBox(array, toCPUDims(dims)));

    if ('positions' in sources && bounds != null) (sources.positions as any).bounds = bounds;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields, items, sources, ...(tensor ?? NO_TENSOR)]);

  inspect({ data: { schema, virtual, data: propData, items, sources }});

  const trigger = useOne(() => signal(), items);

  const view = useRenderProp(props, sources as any);
  return [trigger, view];
  */
};
