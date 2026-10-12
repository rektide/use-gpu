import type { ArchetypeSchema, Ragged, TensorArray, TypedArray, UniformType, VectorLike, VectorLikes } from '@use-gpu/core';
import type { ShaderSource } from '@use-gpu/shader';
import type { Parser } from '@use-gpu/traits';

import { useMemo, useOne } from '@use-gpu/live';
import { clamp, seq } from '@use-gpu/math';
import { toCPUDims, getUniformDims, formatToArchetype } from '@use-gpu/core';
import { trait, combine, optional, useProp } from '@use-gpu/traits/live';
import {
  parseNumber,
  parseInteger,
  parseBoolean,
  parseString,
  parseStringArray,
  parseStringFormatter,
  parseBooleanArray,
  parseColor,
  parseColorOpacity,
  parseColorArray,
  parseColorArrayLike,
  parseColorMultiArray,
  parseVec2,
  parseVec4,
  parseVec2Array,
  parseVec4Array,
  parseVec2MultiArray,
  parseVec2MultiMultiArray,
  parseScalarArray,
  parseScalarArrayLike,
  parseMultiScalarArray,
  parsePosition,
  parsePositionArray,
  parsePositionMultiMultiArray,
  parseRotation,
  parseQuaternion,
  parseScale,
  parseMatrix,
  parseSide,
  parseJoin,
  parseBlending,
  parsePlacement,
  parseWeight,
  parseRange,
  parseRanges2,
  parseRanges3,
  parseRanges4,
  parseAxes2,
  parseAxis,
  parseDomain,
  parsePointShape,
  toChunkCounts,
  makeParseEnum,
} from '@use-gpu/parse';

import { useDataContext } from '@use-gpu/frame';

export const AnchorTrait = trait(
  {
    placement:  parsePlacement,
    offset:     parseVec2,
  },
  {
    placement: 'center',
    offset: [0, 0],
  },
);

export const ArrowTrait = trait(
  {
    size: parseNumber,
  },
  {
    size: 3,
  },
);

export const AxesTrait = trait(
  {
    axes:  parseAxes2,
    range: parseRanges2,
  },
  {
    axes: 'xy',
  },
);

export const AxisTrait = trait(
  {
    axis:  parseAxis,
    range: optional(parseRange),
  },
  {
    axis: 'x',
  }
);

export const FaceTrait = trait(
  {
    flat: optional(parseBoolean),
    side: optional(parseSide),
  },
  {
    side: 'both',
  },
);

export const FontTrait = trait(
  {
    family: optional(parseString),
    weight: optional(parseWeight),
    style: optional(parseString),
  },
);

export const GridTrait = trait(
  {
    axes:  parseAxes2,
    range: optional(parseRanges4),
  },
  {
    axes: 'xy',
  },
);

export const LabelTrait = trait(
  {
    size:  optional(parseNumber),
    depth: parseNumber,
    expand: parseNumber,

    family: optional(parseString),
    weight: optional(parseWeight),
    style: optional(parseString),
  },
  {
    size: 16,
    depth: 0,
    expand: 0,
  },
);

export const LabelsTrait = trait(
  {
    sizes:      optional(parseScalarArray),
    expands:    optional(parseScalarArray),
  },
);

export const LineTrait = trait(
  {
    width: optional(parseNumber),
    depth: parseNumber,
  },
  {
    width: 1,
    depth: 0,
  },
);

export const MarkerTrait = trait(
  {
    shape: optional(parsePointShape),
    hollow: optional(parseBoolean),
    hard: optional(parseBoolean),
    outline: optional(parseNumber),
  },
);

export const ObjectTrait = trait(
  {
    position:   optional(parsePosition),
    scale:      optional(parseScale),
    rotation:   optional(parseNumber),
    matrix:     optional(parseMatrix),
  },
);

export const PointTrait = trait(
  {
    size: parseNumber,
    depth: parseNumber,
  },
  {
    size: 1,
    depth: 0,
  },
);

export const ROPTrait = trait(
  {
    blend: optional(parseBlending),
  },
);

export const ScaleTrait = trait(
  {
    mode:   parseDomain,
    divide: parseNumber,
    unit:   parseNumber,
    base:   parseNumber,
    start:  parseBoolean,
    end:    parseBoolean,
    zero:   parseBoolean,
    factor: parseNumber,
    nice:   parseBoolean,
  },
  {
    mode: 'linear',
    divide: 10,
    unit: 1,
    base: 10,
    start: true,
    end: true,
    zero: true,
    factor: 1,
    nice: true,
  },
);

export const StringTrait = trait(
  {
    label: optional(parseString),
  }
);

export const StringsTrait = trait(
  {
    labels: optional(parseStringArray),
  }
);

export const StrokeTrait = trait(
  {
    join:      optional(parseJoin),
    dash:      optional(parseScalarArray),
    proximity: optional(parseNumber),
  },
);

export const ZIndexTrait = trait(
  {
    zIndex: parseInteger,
  },
  {
    zIndex: 0,
  },
);

// Composite attributes

export const ColorTrait = (
  props: {
    color?: VectorLike | string,
    opacity?: number,
  },
  parsed: {
    color?: string,
  },
) => {
  const {color, opacity = 1} = props;
  const rgba = useMemo(() => {
    const c = parseColorOpacity(color, opacity);
    return c != null ? toCSSColor(c) : undefined;
  }, [color, opacity]);
  parsed.color = rgba;
};

export const ColorsTrait = () => {
  const parseColorProp = optional(parseColor);
  const parseColorsProp = optional(parseColorArray);
  return GenericColorsTrait(parseColorProp, parseColorsProp);
};

export const CompositeColorsTrait = () => {
  const parseColorProp = optional(parseColorArrayLike);
  const parseColorsProp = optional(parseColorMultiArray);
  return GenericColorsTrait(parseColorProp, parseColorsProp);
};

export const GenericColorsTrait = <
  P1 extends Parser<any, any>,
  P2 extends Parser<any, any>
>(parseColorProp: P1, parseColorsProp: P2) => {
  return (
    props: {
      color?: Parameters<P1>[0],
      colors?: Parameters<P2>[0],
      opacity?: number,
    },
    parsed: {
      color?: string,
      colors?: string[],
    },
  ) => {
    const {color, colors, opacity = 1} = props;

    const c = useProp(color, parseColorProp);
    const cs = useProp(colors, parseColorsProp);

    const rgba = useMemo(() => {
      const co = applyOpacity(c as any, opacity);
      return co != null ? (co.length > 4 ? toCSSColors(co) : toCSSColor(co)) : undefined;
    }, [c, opacity]);

    const rgbas = useMemo(() => {
      const cos = applyOpacity(cs, opacity);
      return cos != null ? toCSSColors(cos) : undefined;
    }, [cs, opacity]);

    parsed.color = rgba;
    parsed.colors = rgbas;
  };
}

const applyOpacity = <T extends VectorLike>(colors?: T, opacity: number = 1): T | undefined => {
  if (!colors) return undefined;
  if (opacity == 1) return colors;

  const copy = colors.slice() as T;
  const n = copy.length;
  for (let i = 3; i < n; i += 4) copy[i] *= opacity;
  return copy;
}

const toCSSChannel = (v: number) => ('00' + ((clamp(v, 0, 1) * 255)|0).toString(16)).slice(-2);

export const toCSSColor = <T extends VectorLike>(color?: T): string | undefined => {
  if (color == null) return undefined;
  return '#'
    + toCSSChannel(color[0])
    + toCSSChannel(color[1])
    + toCSSChannel(color[2])
    + toCSSChannel(color[3]);
};

const toCSSColors = <T extends VectorLike>(colors?: T): string[] | undefined => {
  if (!colors) return undefined;

  const out = [];

  const n = colors.length;
  for (let i = 0; i < n; i += 4) {
    out.push('#'
      + toCSSChannel(colors[i  ])
      + toCSSChannel(colors[i+1])
      + toCSSChannel(colors[i+2])
      + toCSSChannel(colors[i+3])
    );
  }

  return out;
};

// Inject tensor arrays from data context if they match an existing undefined prop.
// Record formats of tensor inputs.
// Separate GPU sources from CPU-side data.

export const DataTrait = (keys: string[], canonical: string = 'positions') => {
  const match = new Set(keys);
  return (
    props: object,
    parsed: {
      formats?: Record<string, string>,
      sources?: Record<string, any>,
      tensor?: VectorLike,
      ragged?: Ragged,
    },
  ) => {
    const dataContext = useDataContext();

    const [data, formats, sources] = useMemo(() => {
      const data: Record<string, TypedArray> = {};
      const formats: Record<string, UniformType> = {};
      const sources: Record<string, any> = {};

      let d = 0;
      let f = 0;
      let s = 0;

      for (const k in dataContext) if (match.has(k)) {
        const {array, format, size, ragged} = dataContext[k];
        if (!(k in props)) {
          data[k] = array;
          formats[k] = format;
          d++;
          f++;

          if (k === canonical) {
            parsed.tensor = size;
            parsed.ragged = ragged;
          }
        }
      }

      for (const k in props) if (match.has(k)) {
        const value = (props as any)[k];
        if (value?.array) {
          formats[k] = value.format;
          f++;
        }
      }

      return [d ? data : undefined, f ? formats : undefined, s ? sources : undefined];
      // `parsed` is static
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dataContext, props]);

    if (data) for (const k in data) (parsed as any)[k] = data[k];
    parsed.formats = useOne(() => formats, formats && formatToArchetype(formats));
    parsed.sources = sources;
  };
};

// Chunking

export const ConcaveTrait = trait({
  concave: optional(parseBoolean),
});

export const LoopTrait = trait({
  loop: optional(parseBoolean),
});

export const LoopsTrait = trait({
  loop: optional(parseBoolean),
  loops: optional(parseBooleanArray),
});

export const DirectedTrait = trait({
  start: optional(parseBoolean),
  end: optional(parseBoolean),
});

export const DirectedsTrait = trait({
  start: optional(parseBoolean),
  starts: optional(parseBooleanArray),
  end: optional(parseBoolean),
  ends: optional(parseBooleanArray),
});

export const SegmentsTrait = (
  props: {
    positions?: VectorLikes | VectorLikes[] | TensorArray,
  },
  parsed: {
    positions?: TypedArray,
    chunks?: VectorLike,
    groups?: VectorLike | null,
    formats: Record<string, string>,
    schema: ArchetypeSchema,

    tensor?: number[],
    ragged?: Ragged,
  },
) => {
  const [chunks, groups] = useProp(
    parsed.ragged ?? parsed.tensor ?? props.positions ?? parsed.positions,
    (pos) => {
      if (parsed.ragged) return parsed.ragged;
      if (parsed.tensor) {
        const [segment, ...rest] = parsed.tensor;
        const count = rest.reduce((a: number, b: number) => a * b, 1);
        return [seq(count).map(() => segment), null];
      }
      if (!pos || props.segments) return [];
      const f = (parsed.formats?.position ?? 'vec4<f32>') as UniformType;
      return toChunkCounts(pos, toCPUDims(getUniformDims(f)));
    }
  );
  parsed.chunks = chunks;
  parsed.groups = groups;
};

export const FacetedTrait = (
  props: {
    positions?: VectorLikes | VectorLikes[] | VectorLikes[][],
  },
  parsed: {
    positions?: TypedArray,
    chunks?: VectorLike,
    groups?: VectorLike | null,
    formats: Record<string, string>,
    schema: ArchetypeSchema,

    tensor?: number[],
    ragged?: Ragged,
  },
) => {
  const [chunks, groups] = useProp(
    props.positions ?? parsed.positions,
    (pos) => {
      if (parsed.ragged) return parsed.ragged;
      if (parsed.tensor) {
        const [segment, group, ...rest] = parsed.tensor;
        if (rest.length === 0) {
          const chunks = seq(group).map(() => segment);
          return [chunks, [chunks.length]];
        }
        else {
          const planes = (rest as number[]).reduce((a, b) => a * b, 1);
          const chunks = seq(group * planes).map(() => segment);
          const groups = seq(planes).map(() => group);
          return [chunks, groups];
        }
      }
      if (!pos || props.segments || props.indices) return [];
      const f = (parsed.formats?.position ?? 'vec4<f32>') as UniformType;
      return toChunkCounts(pos, toCPUDims(getUniformDims(f)));
    }
  );
  parsed.chunks = chunks;
  parsed.groups = groups;
};

export const VerticesTrait = trait({
  position: optional(parseVec2),
  positions: optional(parseVec2Array),

  id: optional(parseNumber),
  ids: optional(parseScalarArray),
  lookup: optional(parseNumber),
  lookups: optional(parseScalarArray),
});

export const CompositeVerticesTrait = trait({
  positions: optional(parseVec2MultiMultiArray),

  id: optional(parseScalarArrayLike),
  ids: optional(parseMultiScalarArray),
  lookup: optional(parseScalarArrayLike),
  lookups: optional(parseMultiScalarArray),
});

export const PointTraits = combine(
  ColorsTrait(),
  trait({
    size: optional(parseNumber),
    sizes: optional(parseScalarArray),
  }),
  VerticesTrait,
  DataTrait(['positions', 'colors', 'ids', 'lookups', 'sizes']),

  MarkerTrait,
  PointTrait,
  ROPTrait,
  ZIndexTrait,
);

export const LineTraits = combine(
  CompositeColorsTrait(),
  trait({
    width: optional(parseScalarArrayLike),
    widths: optional(parseMultiScalarArray),
    depth: parseNumber,
  }),
  CompositeVerticesTrait,
  DataTrait(['positions', 'colors', 'ids', 'lookups', 'widths']),
  LoopTrait,
  LoopsTrait,
  SegmentsTrait,

  ROPTrait,
  StrokeTrait,
  ZIndexTrait,
);

export const ArrowTraits = combine(
  CompositeColorsTrait(),
  trait({
    width: optional(parseScalarArrayLike),
    widths: optional(parseMultiScalarArray),
    size: optional(parseScalarArrayLike),
    sizes: optional(parseMultiScalarArray),
    depth: parseNumber,
  }),
  CompositeVerticesTrait,
  DataTrait(['positions', 'colors', 'ids', 'lookups', 'widths', 'sizes']),
  DirectedsTrait,
  LoopTrait,
  LoopsTrait,
  SegmentsTrait,

  ArrowTrait,
  ROPTrait,
  StrokeTrait,
  ZIndexTrait,
);

export const FaceTraits = combine(
  CompositeColorsTrait(),
  CompositeVerticesTrait,
  DataTrait(['positions', 'colors', 'ids', 'lookups']),
  FacetedTrait,

  FaceTrait,
  ROPTrait,
  ZIndexTrait,
);

export const LabelTraits = combine(
  ColorsTrait(),
  trait({
    size: optional(parseNumber),
    sizes: optional(parseScalarArray),

    values: optional(parseScalarArray),
    formatter: optional(parseStringFormatter),
    precision: optional(parseNumber),
  }),
  VerticesTrait,
  DataTrait(['positions', 'values', 'colors', 'ids', 'lookups', 'sizes']),

  AnchorTrait,
  StringTrait,
  StringsTrait,
  LabelTrait,
  LabelsTrait,
  ROPTrait,
  ZIndexTrait,
);

export const TickTraits = combine(
  ColorsTrait(),
  trait({
    width: optional(parseScalarArrayLike),
    widths: optional(parseMultiScalarArray),

    tangent: optional(parsePosition),
    tangents: optional(parsePositionArray),
  }),
  VerticesTrait,
  DataTrait(['positions', 'colors', 'ids', 'lookups', 'widths', 'tangents']),

  LineTrait,
  ROPTrait,
  ZIndexTrait,
);