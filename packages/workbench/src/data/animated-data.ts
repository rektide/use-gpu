import type { LiveComponent, LiveElement } from '@use-gpu/live';
import type { FromSchema, StorageSource, LambdaSource, DataSchema, DataField, VectorLike } from '@use-gpu/core';

import { fence, useOne, useMemo, useRenderProp, useRef, useState } from '@use-gpu/live';
import { clamp, lerp, smoothStep } from '@use-gpu/math';
import {
  getUniformElementType,
  incrementVersion,
  isUniformArrayType,
  toCPUDims,

  copyRecursiveNumberArray,
  generateChunkSlices,
  getBoundingBox,
  toDataBounds,

  normalizeSchema,
  allocateSchema,
  schemaToEmitters,
} from '@use-gpu/core';
import { QueueReconciler, useAnimationFrame, useNoAnimationFrame, useInspectable, useTimeContext } from '@use-gpu/frame';
import { sizeToChunkCounts } from '@use-gpu/parse';

import { useAggregator } from '../hooks/useAggregator';
import { useShaderRef } from '../hooks/useShaderRef';
import { getShader } from '../hooks/useShader';
import { getLambdaSource } from '../hooks/useLambdaSource';

import { BooleanList, SegmentDecorator, resolveSegmentFlag, getMultiChunkCount, getChunkCount } from './data';

import { wgsl } from '@use-gpu/shader/wgsl';

const { floor, max, random, round } = Math;

const DEBUG_VERTICES = false;
const DEBUG_INSTANCES = false;

// Inlined to avoid type mismatches at attribute bindings due to late inferred type
//import { getAnimatedAttribute } from '@use-gpu/wgsl/data/animated-attribute.wgsl';

const {signal} = QueueReconciler;
const NO_TENSOR: number[] = [];

export type MappingType = 'vertices' | 'triangles' | 'quads';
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
  mapping?: MappingType,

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
    mapping,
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
  const itemCount = max(0, count ?? ((data?.length || 0) - skip));

  const inspect = useInspectable();

  const keys = useMemo(
    () => Object.keys(schema).filter(k => virtual?.[k] ?? data?.[0][schema[k].prop ?? k] != null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schema, propData, virtual]
  );

  const dataMemoKey = useMemo(
    () => random(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      skip, itemCount,
      // eslint-disable-next-line react-hooks/exhaustive-deps
      virtual ? (version ?? NaN) : null,
      propData, virtual,
      // eslint-disable-next-line react-hooks/exhaustive-deps
      ...(tensor ?? NO_TENSOR),
    ]
  );

  // Identify an array and index field (if any)
  const [countKey, isArray, isIndexed, isJS] = useMemo(() => {
    const countKey = keys.find(k => isUniformArrayType(schema[k].format as any));
    const indexedKey = keys.find(k => schema[k].index);
    const jsKey = keys.find(k => schema[k].js && transition?.[k]);

    const isArray = !!countKey;
    const isIndexed = !!indexedKey;
    const isJS = !!jsKey;

    return [countKey ?? keys[0], isArray, isIndexed, isJS];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema, transition, ...keys]);

  if (isIndexed) throw new Error("<AnimatedData> Cannot handle indexed data");
  if (isJS) throw new Error("<AnimatedData> Cannot animate JS-only data");

  // Make transition schema
  const [transitionSchema, uploadedSchema] = useMemo(() => {
    const transitionSchema: Record<string, DataField> = {};
    const uploadedSchema: Record<string, DataField> = {};

    for (const k in schema) {
      const {format} = schema[k];
      transitionSchema[k + 'To'] = {prop: k, ...schema[k]};
      transitionSchema[k + 'From'] = {format};

      uploadedSchema[k + 'To'] = schema[k];
      if (transition?.[k]) uploadedSchema[k + 'From'] = {format};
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
  const [chunks, groups] = useMemo(() => {
    let chunks = null;
    let groups = null;

    if (isArray) {
      if (tensor) {
        [chunks, groups] = sizeToChunkCounts(tensor);
      }
      else if (segments) {
        [, chunks, groups] = getMultiChunkCount(schema, countKey, itemCount, data, virtual, skip);
      }
      else {
        [, chunks] = getChunkCount(schema, countKey, itemCount, data, virtual, skip);
      }
    }

    return [chunks, groups];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema, segments, countKey, isArray, dataMemoKey]);

  // Keep last data state
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const dataPlacementByKey = useMemo(() => new Map<ItemKey, number>(), [schema, transition]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const instancePlacementByKey = useMemo(() => new Map<ItemKey, number>(), [schema, transition]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const exitingKeys = useMemo(() => new Set<ItemKey>, [schema, transition]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const itemChunksByKey = useMemo(() => new Map<ItemKey, VectorLike | null>(), [schema, transition]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mergedChunksByKey = useMemo(() => new Map<ItemKey, VectorLike | null>(), [schema, transition]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const loopsByKey = useMemo(() => new Map<ItemKey, boolean>(), [schema, transition]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const startsByKey = useMemo(() => new Map<ItemKey, boolean>(), [schema, transition]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const endsByKey = useMemo(() => new Map<ItemKey, boolean>(), [schema, transition]);

  const fractionRef = useOne(() => ({current: 0}));
  const timeRef = useOne(() => ({current: 0}), dataMemoKey);

  // Bump transition on complete to do cleanup
  const [transitionVersion, setTransitionVersion] = useState(0);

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

    instanceMappingFrom,
    instanceMappingTo,
  ] = useMemo(() => {

    let resolvedItemCount = 0;
    let resolvedVertexCount = 0;
    const resolvedChunks: number[] | null = chunks ? [] : null;
    const resolvedGroups: number[] | null = groups ? [] : null;

    const resolvedLoops: boolean | boolean[] = Array.isArray(loops) ? [] : loops;
    const resolvedStarts: boolean | boolean[] = Array.isArray(starts) ? [] : starts;
    const resolvedEnds: boolean | boolean[] = Array.isArray(ends) ? [] : ends;

    const dataMappingFrom: (number | null)[] | null = chunks ? [] : null;
    const dataMappingTo: (number | null)[] | null = chunks ? [] : null;

    const instanceMappingFrom: (number | null)[] = [];
    const instanceMappingTo: (number | null)[] = [];

    // Delete exiting placements only if transition completed
    const {current: fraction} = fractionRef;
    const didComplete = fraction === 1;
    if (didComplete) {
      for (const key of exitingKeys.values()) {
        dataPlacementByKey?.delete(key);
        instancePlacementByKey.delete(key);

        itemChunksByKey.delete(key);
        mergedChunksByKey.delete(key);

        if (Array.isArray(resolvedLoops)) {
          loopsByKey.delete(key);
        }
        if (Array.isArray(resolvedStarts)) {
          startsByKey.delete(key);
        }
        if (Array.isArray(resolvedEnds)) {
          endsByKey.delete(key);
        }
      }
    }
    exitingKeys.clear();

    //const pendingDataKeys = chunks ? new Set(dataPlacementByKey.keys()) : null;
    const pendingInstanceKeys = new Set(instancePlacementByKey.keys());

    // Map vertices
    const enterData = (to: number) => {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      dataMappingTo!.push(to);
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      dataMappingFrom!.push(null);
    };

    const updateData = (to: number, from: number) => {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      dataMappingTo!.push(to);
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      dataMappingFrom!.push(from);
    };

    const exitData = (from: number) => {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      dataMappingTo!.push(null);
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      dataMappingFrom!.push(from);
    };

    // Map instances
    const enterInstance = (to: number) => {
      instanceMappingTo.push(to);
      instanceMappingFrom.push(null);
    };

    const updateInstance = (to: number, from: number) => {
      instanceMappingTo.push(to);
      instanceMappingFrom.push(from);
    };

    const exitInstance = (from: number) => {
      instanceMappingTo.push(null);
      instanceMappingFrom.push(from);
    };

    // Visit a chunk's vertices
    const iterateChunks = (
      chunks: VectorLike,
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

    // Reconcile a chunk's vertices with previous state
    const reconcileChunks = (
      chunks: VectorLike,
      lastChunks: VectorLike,
      lastMergedChunks: VectorLike,
      fn: (index: number, lastIndex: number) => void,
    ) => {
      //let chunkIndex = 0;
      //let lastChunkIndex = 0;

      const mergedChunks = [];

      const groupCount = chunks.length;
      const lastGroupCount = lastChunks.length;

      const maxGroupCount = max(groupCount, lastGroupCount);
      const lastMergedGroupCount = lastMergedChunks.length;

      if (resolvedGroups) resolvedGroups.push(maxGroupCount);

      for (let g = 0; g < maxGroupCount; ++g) {
        const chunkCount = g < groupCount ? chunks[g] : 0;
        const lastChunkCount = g < lastGroupCount ? lastChunks[g] : 0;

        const maxChunkCount = max(chunkCount, lastChunkCount);
        const lastMergedChunkCount = g < lastMergedGroupCount ? lastMergedChunks[g] : 0;

        if (resolvedChunks) resolvedChunks.push(maxChunkCount);
        mergedChunks.push(maxChunkCount);

        for (let c = 0; c < maxChunkCount; ++c) {
          //const ci = c < chunkCount ? chunkIndex++ : chunkCount ? chunkIndex - 1 : null;
          //const lci = c < lastChunkCount ? lastChunkIndex++ : lastChunkCount ? lastChunkIndex - 1 : null;

          //const ci = round(c / (maxChunkCount - 1) * (chunkCount - 1));
          //const lci = round(c / (maxChunkCount - 1) * (lastChunkCount - 1));

          if (mapping === 'quads') {
            const v = c % 6;
            const f = floor(c / 6);

            const ci = round(f / max(1, floor(maxChunkCount / 6) - 1) * max(0, floor(chunkCount / 6) - 1));
            const lci = round(
              round(f / max(1, floor(maxChunkCount / 6) - 1) * max(0, floor(lastChunkCount / 6) - 1))
              / max(1, floor(lastChunkCount / 6) - 1) * max(0, floor(lastMergedChunkCount / 6) - 1)
            );
            fn(ci * 6 + v, lci * 6 + v);
          }
          else if (mapping === 'triangles') {
            const v = c % 3;
            const f = floor(c / 3);

            const ci = round(f / max(1, floor(maxChunkCount / 3) - 1) * max(0, floor(chunkCount / 3) - 1));
            const lci = round(
              round(f / max(1, floor(maxChunkCount / 3) - 1) * max(0, floor(lastChunkCount / 3) - 1))
              / max(1, floor(lastChunkCount / 3) - 1) * max(0, floor(lastMergedChunkCount / 3) - 1)
            );
            fn(ci * 3 + v, lci * 3 + v);
          }
          else {
            const ci = round(c / max(1, maxChunkCount - 1) * max(1, chunkCount - 1));
            const lci = round(
              round(c / max(1, maxChunkCount - 1) * max(1, lastChunkCount - 1))
              / max(1, lastChunkCount - 1) * max(1, lastMergedChunkCount - 1)
            );
            fn(ci, lci);
          }
        }
      }

      return mergedChunks;
    }

    const keyAccessor = virtual?.key;
    //const keysAccessor = virtual?.keys;

    let chunkIndex = 0;
    let dataIndex = 0;
    for (let i = 0; i < itemCount; ++i) {
      const key = (keyAccessor ? keyAccessor(i + skip) : data ? data[i + skip].key : null) ?? i;
      //const keys = keysAccessor ? keysAccessor(i + skip) : data ? data[i + skip].keys : null;

      if (Array.isArray(resolvedLoops)) {
        const loop = !!(loops as boolean[])[i];
        resolvedLoops.push(loop);
        loopsByKey.set(key, loop);
      }
      if (Array.isArray(resolvedStarts)) {
        const start = !!(starts as boolean[])[i];
        resolvedStarts.push(start);
        startsByKey.set(key, start);
      }
      if (Array.isArray(resolvedEnds)) {
        const end = !!(ends as boolean[])[i];
        resolvedEnds.push(end);
        endsByKey.set(key, end);
      }

      if (key == null/* && keys == null*/) throw new Error(`<AnimatedData> Missing key(s) for item ${i + skip}`);

      //if (keys) {
      //}
      //else {
        const baseIndex = dataIndex;

        // Transition vertices
        if (chunks) {
          if (DEBUG_VERTICES) console.log('---');

          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
          const dataPlacement = dataMappingTo!.length;

          const itemChunks = groups ? chunks.slice(chunkIndex, chunkIndex + groups[i]) : [chunks[i]];
          chunkIndex += itemChunks.length;
          dataIndex += (itemChunks as number[]).reduce((a, b) => a + b, 0);

          const lastDataPlacement = dataPlacementByKey.get(key);
          const lastItemChunks = itemChunksByKey.get(key);
          const lastMergedChunks = mergedChunksByKey.get(key);

          if (lastDataPlacement != null && lastItemChunks != null && lastMergedChunks != null) {
            const mergedChunks = reconcileChunks(
              itemChunks,
              didComplete ? lastItemChunks : lastMergedChunks,
              lastMergedChunks,
              (index, lastIndex) => {
                if (DEBUG_VERTICES) console.log({index, lastIndex});
                if (DEBUG_VERTICES) console.log({t: baseIndex + index, f: lastDataPlacement + lastIndex});

                if (index != null) {
                  if (lastIndex == null) enterData(baseIndex + index);
                  else updateData(baseIndex + index, lastDataPlacement + lastIndex);
                }
                else if (lastIndex != null) exitData(lastDataPlacement + lastIndex);
                resolvedVertexCount++;
              }
            );

            mergedChunksByKey.set(key, mergedChunks);
          }
          else {
            if (DEBUG_VERTICES) console.log("iterate", itemChunks);
            iterateChunks(itemChunks, (index) => {
              enterData(baseIndex + index);
              resolvedVertexCount++;
            });
            mergedChunksByKey.set(key, itemChunks as number[]);
          }

          itemChunksByKey.set(key, itemChunks as number[]);
          dataPlacementByKey.set(key, dataPlacement);
        }
        else {
          resolvedVertexCount++;
          dataIndex++;
        }

        // Transition instances
        const instancePlacement = instanceMappingTo.length;
        const lastInstancePlacement = instancePlacementByKey.get(key);
        if (lastInstancePlacement == null) {
          enterInstance(instancePlacement);
        }
        else {
          updateInstance(instancePlacement, lastInstancePlacement);
        }
        instancePlacementByKey.set(key, instancePlacement);

        pendingInstanceKeys.delete(key);
      //}
      resolvedItemCount++;
    }

    for (const key of pendingInstanceKeys.values()) {
      if (chunks) {
        const lastDataPlacement = dataPlacementByKey.get(key);
        const lastMergedChunks = mergedChunksByKey.get(key);
        const lastItemChunks = itemChunksByKey.get(key);

        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        const dataPlacement = dataMappingTo!.length;

        // Exit vertices
        if (lastDataPlacement != null && lastMergedChunks != null && lastItemChunks != null) {
          const mergedChunks = reconcileChunks(
            didComplete ? lastItemChunks : lastMergedChunks,
            didComplete ? lastItemChunks : lastMergedChunks,
            lastMergedChunks,
            (index, lastIndex) => {
              exitData(lastDataPlacement + lastIndex);
              resolvedVertexCount++;
            }
          );
          mergedChunksByKey.set(key, mergedChunks);
        }

        dataPlacementByKey.set(key, dataPlacement);
      }
      else {
        resolvedVertexCount++;
      }

      // Exit instances
      const instancePlacement = instanceMappingTo.length;
      const lastInstancePlacement = instancePlacementByKey.get(key);
      if (lastInstancePlacement != null) {
        exitInstance(lastInstancePlacement);
        instancePlacementByKey.set(key, instancePlacement);
      }

      if (Array.isArray(resolvedLoops)) {
        resolvedLoops.push(!!loopsByKey.get(key));
      }
      if (Array.isArray(resolvedStarts)) {
        resolvedStarts.push(!!startsByKey.get(key));
      }
      if (Array.isArray(resolvedEnds)) {
        resolvedEnds.push(!!endsByKey.get(key));
      }

      exitingKeys.add(key);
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

      instanceMappingFrom,
      instanceMappingTo,
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transitionSchema, transitionVersion, dataPlacementByKey, instancePlacementByKey, exitingKeys, itemChunksByKey, loopsByKey, startsByKey, endsByKey, dataMemoKey, fractionRef]);

  if (DEBUG_VERTICES) console.log({dataMappingTo, dataMappingFrom});
  if (DEBUG_INSTANCES) console.log({instanceMappingTo, instanceMappingFrom});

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
    [dataMappingFrom, dataMappingTo, instanceMappingFrom, instanceMappingTo],
  );

  // Update attributes data from last attributes
  const lastAttributesRef = useRef(attributes);
  useMemo(() => {
    const {current: lastAttributes} = lastAttributesRef;

    // Arrange enter/update/exit
    for (const k in schema) {
      const accessor = virtual?.[k];
      if (!accessor && !data) continue;

      const t = transition?.[k];

      // Keep CPU-only layout, as useAggregator will widen for us
      const {format, dims, depth, prop} = fields[k + 'To'];
      const dimsIn = toCPUDims(dims);

      const lastTo = lastAttributes[k + 'To'];
      const lastFrom = lastAttributes[k + 'From'];
      const currentTo = attributes[k + 'To'];
      const currentFrom = attributes[k + 'From'];

      const isArrayAttribute = isUniformArrayType(format);
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      const mappingFrom = isArrayAttribute ? dataMappingFrom! : instanceMappingFrom;
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      const mappingTo = isArrayAttribute ? dataMappingTo! : instanceMappingTo;

      const n = mappingTo.length;

      // Flatten current data into current From buffer (temporary)
      {
        let base = 0;
        for (let i = 0; i < itemCount; ++i) {
          const from = accessor ? accessor(i + skip) : data ? data[i + skip][prop!] : 0;
          base += copyRecursiveNumberArray(from, currentFrom, dimsIn, dimsIn, depth, base, 1);
        }
      }

      // Re-arrange current data from (temporary) current From to current To
      {
        let base = 0;
        for (let i = 0; i < n; ++i) {
          const toIndex = mappingTo[i];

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
          const fromIndex = mappingFrom[i];
          const toIndex = mappingTo[i];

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
        const {current: fraction} = fractionRef;

        let base = 0;
        for (let i = 0; i < n; ++i) {
          const fromIndex = mappingFrom[i];

          if (fromIndex != null) {
            // Update or Exit
            const f = fromIndex * dimsIn;
            for (let i = 0; i < dimsIn; ++i) currentFrom[base + i] = lerp(lastFrom[f + i], lastTo[f + i], fraction);
          }

          base += dimsIn;
        }
      }

      // (transition) Set target for enter/exit
      if (t) {
        let base = 0;

        if (t === 'value') {
          for (let i = 0; i < n; ++i) {
            const fromIndex = mappingFrom[i];
            const toIndex = mappingTo[i];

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
            const fromIndex = mappingFrom[i];
            const toIndex = mappingTo[i];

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
            const fromIndex = mappingFrom[i];
            const toIndex = mappingTo[i];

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

  if (DEBUG_INSTANCES) console.log({attributes});

  // Get emitters for data + segment data
  const [mergedSchema, emitters, total, slices] = useMemo(() => {
    if (!isArray || !segments) {
      let slices: number[] | undefined = undefined;
      if (resolvedChunks) {
        slices = [];
        generateChunkSlices(slices, resolvedChunks, resolvedGroups);
      }
      return [uploadedSchema, schemaToEmitters(uploadedSchema, attributes), resolvedVertexCount, slices];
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

    return [mergedSchema, emitters, total, segmentData.slices];
  }, [uploadedSchema, fields, countKey, attributes, segments, resolvedChunks, resolvedGroups, resolvedLoops, resolvedStarts, resolvedEnds, resolvedVertexCount, isArray]);

  // Make aggregate chunk
  const items = useMemo(() => [{
    count: total,
    indexed: total,
    instanced: resolvedItemCount,
    slices,
    archetype,
    attributes: emitters,
  }], [total, resolvedItemCount, slices, archetype, emitters]);

  // Aggregate into struct buffers by access policy
  const {sources: rawSources} = useAggregator(mergedSchema, items);

  inspect({ data: { schema, virtual, data: propData, items, sources: rawSources }});

  const Run = () => {
    const {elapsed, delta} = useTimeContext();

    useOne(() => {
      // Increment clock
      timeRef.current += delta * speed;
    }, elapsed);

    const wasFinished = fractionRef.current === 1;

    const time = max(0, timeRef.current / 1000);
    const fraction = fractionRef.current = smoothStep(clamp(time / duration, 0, 1));
    const finished = fraction === 1;

    const f = useShaderRef(clamp(fraction, 0.002, 0.998));

    // Run if not finished
    if (!finished) useAnimationFrame();
    else useNoAnimationFrame();

    // Trigger cleanup if completed
    if (!wasFinished && finished) setTransitionVersion(incrementVersion);

    const trigger = useOne(() => signal(), elapsed);

    // Create animated sources
    const sources = useMemo(() => {
      const sources: Record<string, LambdaSource> = {};
      for (const k in schema) {
        if (transition?.[k]) {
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
  return mix(f, t, fraction);
};
            `,
            [
              rawSources[k + 'From'].shader,
              rawSources[k + 'To'].shader,
              f
            ],
          ), rawSources[k + 'To']);
        }
        else if (schema[k]) {
          sources[k] = rawSources[k + 'To'];
        }
      }

      sources.instances = rawSources.instances;
      sources.segments = rawSources.segments;
      sources.anchors = rawSources.anchors;
      sources.trims = rawSources.trims;

      return sources;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rawSources, f]);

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
  };

  return fence(null, Run);
};
