import type { LiveComponent, LiveElement } from '@use-gpu/live';
import type { CPUGeometry, GPUGeometry, StorageSource, LambdaSource } from '@use-gpu/core';

import { use, useMemo, useOne, useRenderProp } from '@use-gpu/live';
import { getUniformDims, toCPUDims, toUnweldedArray } from '@use-gpu/core';
import { toMurmur53 } from '@use-gpu/state';
import mapValues from 'lodash/mapValues.js';

import { AnimatedData, MappingType, TransitionType } from './animated-data';

export type AnimatedGeometryDataProps = CPUGeometry & {
  /** Generate transition data for attributes */
  transition?: Record<string, TransitionType>,
  mapping?: MappingType,

  /** Timing */
  duration?: number,
  speed?: number,

  render?: (source: GPUGeometry) => LiveElement,
  children?: (source: GPUGeometry) => LiveElement,
};

export const AnimatedGeometryData: LiveComponent<AnimatedGeometryDataProps> = (props: AnimatedGeometryDataProps) => {
  const {
    topology,
    attributes,
    formats,
    unwelded,

    transition,
    mapping,
    duration,
    speed,
  } = props;

  const resolvedAttributes = useMemo(() => {
    const {indices} = attributes;

    const attr = indices ? {} : attributes;
    if (indices) {
      for (const k in attributes) if (k !== 'indices') {
        const dims = toCPUDims(getUniformDims(formats[k]));
        attr[k] = !unwelded?.[k] ? toUnweldedArray(attributes[k], indices, dims) : attributes[k];
      }
    }

    return attr;
  }, [attributes, formats, unwelded]);

  const schema = useMemo(() =>
    mapValues(resolvedAttributes, (_, k) => ({
      format: `array<${formats[k]}>`,
    })),
    [resolvedAttributes, formats],
  );

  const resolvedSchema = useOne(() => schema, toMurmur53(schema));

  return (
    use(AnimatedData, {
      schema: resolvedSchema,
      data: resolvedAttributes,
      transition,
      mapping,
      duration,
      speed,
      render: (sources: Record<string, StorageSource | LambdaSource>) => {
        const out = {
          topology,
          attributes: sources,
        };
        return useRenderProp(props, out);
      },
    })
  );
};
