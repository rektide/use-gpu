import type { LiveComponent, LiveElement } from '@use-gpu/live';
import type { ArrowFunction, FromSchema, TypedArray, StorageSource, LambdaSource, DataSchema, DataField, DataBounds, VectorLike, UniformType } from '@use-gpu/core';

import { fence, useCallback, useOne, useMemo, useRenderProp, useRef } from '@use-gpu/live';
import { clamp } from '@use-gpu/math';
import {
  toCPUDims,
  isUniformArrayType,
  isTypedArray,
  getUniformDims,

  copyRecursiveNumberArray,
  getUniformElementType,
  getBoundingBox,
  toDataBounds,

  normalizeSchema,
  allocateSchema,
  schemaToEmitters,
} from '@use-gpu/core';
import { QueueReconciler, useAnimationFrame, useNoAnimationFrame, useBufferedSize, useInspectable, useTimeContext } from '@use-gpu/frame';
import { useAggregator } from '../hooks/useAggregator';
import { useShaderRef } from '../hooks/useShaderRef';
import { getShader } from '../hooks/useShader';
import { getLambdaSource } from '../hooks/useLambdaSource';

import { resolveSegmentFlag, getMultiChunkCount, getChunkCount } from './data';

import { wgsl } from '@use-gpu/shader/wgsl';

// Inlined to avoid type mismatches at attribute bindings due to late inferred type
//import { getAnimatedAttribute } from '@use-gpu/wgsl/data/animated-attribute.wgsl';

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
  
  /** Timing */
  duration?: number,
  speed?: number,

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
    duration = 0.1,
    speed = 1,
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
    const indexedKey = keys.find(k => schema[k].index);
    const jsKey = keys.find(k => schema[k].js && transition[k]);

    const isArray = !!countKey;
    const isIndexed = !!indexedKey;
    const isJS = !!jsKey;

    return [countKey ?? keys[0], isArray, isIndexed];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema, transition, ...keys]);

  if (isIndexed) throw new Error("<AnimatedData> Cannot handle indexed data");
  if (isJS) throw new Error("<AnimatedData> Cannot animate JS-only data");

  // Make transition schema
  const [transitionSchema, uploadedSchema] = useMemo(() => {
    const transitionSchema = {};
    const uploadedSchema = {};

    for (const k in schema) {
      const {format} = schema[k];
      transitionSchema[k + 'To'] = schema[k];
      transitionSchema[k + 'From'] = {format};

      uploadedSchema[k + 'To'] = schema[k];
      if (transition[k]) uploadedSchema[k + 'From'] = {format};
    }
    
    return [transitionSchema, uploadedSchema];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema, transition, isArray, ...keys]);

  // Resolve segment flags
  const [loops, starts, ends] = useMemo(() => {
    const loops  = resolveSegmentFlag(itemCount, loop, skip);
    const starts = resolveSegmentFlag(itemCount, start, skip);
    const ends   = resolveSegmentFlag(itemCount, end, skip);
  
    return [loops, starts, ends];
  }, [itemCount, loop, start, end, skip]);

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
  const loopsByKey = useMemo(() => new Map<ItemKey, boolean>(), [schema, transition]);
  const startsByKey = useMemo(() => new Map<ItemKey, boolean>(), [schema, transition]);
  const endsByKey = useMemo(() => new Map<ItemKey, boolean>(), [schema, transition]);

  // Reconcile data and chunk/group mapping
  const [
    resolvedChunks,
    resolvedGroups,
    resolvedVertexCount,
    resolvedItemCount,

    resolvedLoops,
    resolvedStarts,
    resolvedEnds,
    
    dataMappingFrom,
    dataMappingTo,
  ] = useMemo(() => {

    let resolvedItemCount = 0;
    let resolvedVertexCount = 0;
    const resolvedChunks = chunks ? [] : null;
    const resolvedGroups = groups ? [] : null;
    
    const resolvedLoops = Array.isArray(loops) ? [] : loops;
    const resolvedStarts = Array.isArray(starts) ? [] : starts;
    const resolvedEnds = Array.isArray(ends) ? [] : ends;

    const dataMappingFrom = [];
    const dataMappingTo = [];

    const pendingKeys = new Set(placementByKey.keys());

    const enter = (to: number) => {
      dataMappingTo.push(to);
      dataMappingFrom.push(null);
    };

    const update = (to: number, from: number) => {
      dataMappingTo.push(to);
      dataMappingFrom.push(from);
    };

    const exit = (from: number) => {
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
      //const keys = keysAccessor ? keysAccessor(i + skip) : data ? data[i + skip].keys : null;
      
      if (Array.isArray(resolvedLoops)) {
        const loop = !!loops[i];
        resolvedLoops.push(loop);
        loopsByKey.set(key, loop);
      }
      if (Array.isArray(resolvedStarts)) {
        const start = !!starts[i];
        resolvedStarts.push(start);
        startsByKey.set(key, loop);
      }
      if (Array.isArray(resolvedEnds)) {
        const end = !!ends[i];
        resolvedEnds.push(end);
        endsByKey.set(key, end);
      }

      if (key == null/* && keys == null*/) throw new Error(`<AnimatedData> Missing key(s) for item ${i + skip}`);

      //if (keys) {
      //}
      //else {
        const placement = dataMappingTo.length;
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
      //}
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

      if (Array.isArray(resolvedLoops)) {
        resolvedLoops.push(!!loopsByKey.get(key));
        loopsByKey.remove(key);
      }
      if (Array.isArray(resolvedStarts)) {
        resolvedLoops.push(!!startsByKey.get(key));
        startsByKey.remove(key);
      }
      if (Array.isArray(resolvedEnds)) {
        resolvedLoops.push(!!endsByKey.get(key));
        endsByKey.remove(key);
      }

      placementByKey.delete(key);
      resolvedItemCount++;
    }
    
    return [
      resolvedChunks,
      resolvedGroups,
      resolvedVertexCount,
      resolvedItemCount,

      resolvedLoops,
      resolvedStarts,
      resolvedEnds,
    
      dataMappingFrom,
      dataMappingTo,
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transitionSchema, placementByKey, itemChunksByKey, loopsByKey, startsByKey, endsByKey, dataMemoKey]);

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
    [dataMappingFrom, dataMappingTo],
  );

  // Update attributes data from last attributes
  const lastAttributesRef = useRef(attributes);
  useMemo(() => {
    const {current: lastAttributes} = lastAttributesRef;

    // Arrange enter/update/exit
    const n = dataMappingTo.length;

    for (const k in schema) {
      const accessor = virtual?.[k];
      if (!accessor && !data) continue;

      const t = transition[k];

      // Keep CPU-only layout, as useAggregator will widen for us
      const {dims, depth, prop} = fields[k + 'To'];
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
            const t = toIndex * dimsIn;
            for (let i = 0; i < dimsIn; ++i) currentTo[base + i] = currentFrom[t + i];
          }

          base += dimsIn;
        }
      }

      // (no transition) Copy old data from last To to current To
      if (t == null) {
        let base = 0;
        for (let i = 0; i < n; ++i) {
          const fromIndex = dataMappingFrom[i];
          const toIndex = dataMappingTo[i];

          if (fromIndex != null && toIndex == null) {
            // Exit
            const f = fromIndex * dimsIn;
            for (let i = 0; i < dimsIn; ++i) currentTo[base + i] = lastTo[f + i];
          }

          base += dimsIn;
        }
      }
      
      // (transition) Copy old data from last From/To to current From
      if (t) {
        let base = 0;
        for (let i = 0; i < n; ++i) {
          const fromIndex = dataMappingFrom[i];

          if (fromIndex != null) {
            // Update or Exit
            // TODO: lerp lastFrom/lastTo
            const f = fromIndex * dimsIn;
            for (let i = 0; i < dimsIn; ++i) currentFrom[base + i] = lastTo[f + i];
          }

          base += dimsIn;
        }
      }
      
      // (transition) Set target for enter/exit
      if (t) {
        let base = 0;

        if (t === 'value') {
          for (let i = 0; i < n; ++i) {
            const fromIndex = dataMappingFrom[i];
            const toIndex = dataMappingTo[i];

            if (fromIndex == null && toIndex != null) {
              for (let i = 0; i < dimsIn; ++i) currentFrom[base + i] = currentTo[base + i];
            }
            else if (fromIndex != null && toIndex == null) {
              for (let i = 0; i < dimsIn; ++i) currentTo[base + i] = currentFrom[base + i];
            }
            base += dimsIn;
          }
        }

        else if (t === 'opacity') {
          for (let i = 0; i < n; ++i) {
            const fromIndex = dataMappingFrom[i];
            const toIndex = dataMappingTo[i];

            if (fromIndex == null && toIndex != null) {
              for (let i = 0; i < dimsIn; ++i) currentFrom[base + i] = i < 3 ? currentTo[base + i] : 0;
            }
            else if (fromIndex != null && toIndex == null) {
              for (let i = 0; i < dimsIn; ++i) currentTo[base + i] = i < 3 ? currentFrom[base + i] : 0;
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

  // Get emitters for data + segment data
  const [mergedSchema, emitters, total, indexed, slices] = useMemo(() => {
    if (!isArray || !segments) {
      let slices = undefined;
      if (chunks) {
        slices = [];
        generateChunkSlices(slices, chunks, groups);
      }
      return [uploadedSchema, schemaToEmitters(uploadedSchema, attributes), resolvedVertexCount, resolvedVertexCount, slices];
    }

    const {array, dims} = fields[countKey + 'To'] ?? fields[countKey];

    const segmentData = segments({
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        chunks: resolvedChunks!,
        groups: resolvedGroups,
        positions: array,
        dims: toCPUDims(dims),
        loops: resolvedLoops,
        starts: resolvedStarts,
        ends: resolvedEnds,
    });

    const {count: total, schema: segmentSchema, ...rest} = segmentData;
    for (const k in rest) if (attributes[k]) throw new Error(`Attribute name '${k}' reserved for segment data.`);

    const mergedSchema = {...uploadedSchema, ...segmentSchema};
    const emitters = schemaToEmitters(mergedSchema, {...attributes, ...rest});

    return [mergedSchema, emitters, total, total, segmentData.slices];
  }, [uploadedSchema, fields, countKey, attributes, segments, resolvedChunks, resolvedGroups, resolvedLoops, resolvedStarts, resolvedEnds, isArray, vertexCount]);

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
  const {sources: rawSources} = useAggregator(mergedSchema, items);

  inspect({ data: { schema, virtual, data: propData, items, sources: rawSources }});

  const timeRef = useOne(() => ({current: 0}), dataMemoKey);

  const Run = useCallback(() => {  
    const {elapsed, delta} = useTimeContext();

    useOne(() => {
      // Increment clock
      timeRef.current += delta * speed;
    }, elapsed);

    const time = Math.max(0, timeRef.current / 1000);
    const fraction = clamp(time / duration, 0, 1);
    const finished = fraction === 1;
    
    const f = useShaderRef(fraction);

    // Run if not paused or not converged
    if (!finished) useAnimationFrame();
    else useNoAnimationFrame();

    const trigger = useOne(() => signal(), elapsed);

    // Create animated sources
    const sources = useMemo(() => {
      const sources = {};
      for (const k in schema) {
        if (transition[k]) {
          const {format} = schema[k];
          const type = getUniformElementType(format);

          sources[k] = getLambdaSource(getShader(
            wgsl`
@link fn getFrom(i: u32) -> ${type};
@link fn getTo(i: u32) -> ${type};
@link fn getFraction(i: u32) -> f32;

@export fn getAnimatedAttribute(i: u32) -> ${type} {
  let f = getFrom(i);
  let t = getTo(i);
  let fraction = getFraction(i);
  return mix(f, t, smoothstep(0.0, 1.0, fraction));
};
            `,
            [
              rawSources[k + 'From'].shader,
              rawSources[k + 'To'].shader,
              f
            ],
          ), rawSources[k + 'To']);
        }
        else {
          sources[k] = rawSources[k + 'To'];
        }
      }

      return sources;
    }, [rawSources]);

    useMemo(() => {
      // Tag output with tensor size
      if (tensor) for (const k in sources) (sources as any)[k].size = tensor;

      // Tag positions with bounds
      if (!fields.positions) return;

      const {array, dims} = fields.positions;
      const bounds = toDataBounds(getBoundingBox(array, toCPUDims(dims)));

      if ('positions' in sources && bounds != null) (sources.positions as any).bounds = bounds;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fields, items, sources, total, ...(tensor ?? NO_TENSOR)]);

    const view = useRenderProp(props, sources as any);
    return [trigger, view];
  }, [fields, items, rawSources, total, duration, speed, tensor]);

  return fence(null, Run);
};
