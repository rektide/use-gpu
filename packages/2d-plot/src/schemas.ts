import type { ArchetypeSchema } from '@use-gpu/core';
import { isUniformArrayType } from '@use-gpu/core';

type CompactSchema = {
  single?: string,     // singular prop
  composite?: boolean, // singular is array

  // ArchetypeSchema
  format: string,
  ref?: boolean,
  js?: boolean,
  index?: boolean | (boolean | number)[],
  unwelded?: boolean,
};

const expandArrays = (schema: Record<string, CompactSchema>): ArchetypeSchema => {
  const out: ArchetypeSchema = {};
  for (const k in schema) {
    const {format, single, ref, ...rest} = schema[k];
    const composite = isUniformArrayType(format);
    const array = `array<${format}>`;

    if (ref && single != null) {
      out[single] = { format: array, name: k, ref, ...rest };
      continue;
    }

    out[k] = { format: array, ...rest };
    if (single) {
      if (composite) out[single] = { format, name: k };
      else out[single] = { format, name: k, spread: k, ...rest };
    }
  }
  return out;
};

export const SHAPE_SCHEMA = expandArrays({
  ids:        {format: 'u32', single: 'id'},
  lookups:    {format: 'u32', single: 'lookup'},
  colors:     {format: 'vec4<f32>', single: 'color'},
  zBiases:    {format: 'f32', single: 'zBias'},
});

export const MATRIX_SCHEMA = expandArrays({
  matrices: {format: 'mat3x3<f32>', single: 'matrix', ref: true},
});

export const POINT_SCHEMA = {
  ...expandArrays({
    positions: {format: 'vec2<f32>', single: 'position'},
    sizes:     {format: 'f32', single: 'size'},
  }),
  ...SHAPE_SCHEMA,
  ...MATRIX_SCHEMA,
};

export const POINT_CLOUD_SCHEMA = {
  ...expandArrays({
    positions: {format: 'array<vec2<f32>>'},
    sizes:     {format: 'f32', single: 'size'},
  }),
  ...SHAPE_SCHEMA,
  ...MATRIX_SCHEMA,
};

export const LINE_SCHEMA = {
  ...expandArrays({
    positions: {format: 'array<vec2<f32>>'},
    widths:    {format: 'f32', single: 'width'},
  }),
  ...SHAPE_SCHEMA,
  ...MATRIX_SCHEMA,
};

export const ARROW_SCHEMA = {
  ...expandArrays({
    positions: {format: 'array<vec2<f32>>'},
    widths:    {format: 'f32', single: 'width'},
    sizes:     {format: 'f32', single: 'size'},
  }),
  ...SHAPE_SCHEMA,
  ...MATRIX_SCHEMA,
};

export const FACE_SCHEMA = {
  ...expandArrays({
    positions: {format: 'array<array<vec2<f32>>>'},
  }),
  ...SHAPE_SCHEMA,
  ...MATRIX_SCHEMA,
};

export const LABEL_SCHEMA = {
  ...expandArrays({
    positions: {format: 'vec2<f32>', single: 'position'},
    sizes:     {format: 'f32', single: 'size'},
  }),
  ...SHAPE_SCHEMA,
  ...MATRIX_SCHEMA,
};

export const TICK_SCHEMA = {
  ...expandArrays({
    positions: {format: 'array<vec2<f32>>'},
    tangents: {format: 'array<vec2<f32>>'},
  }),
  ...SHAPE_SCHEMA,
};
