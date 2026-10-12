import type { LiveComponent } from '@use-gpu/live';
import type { ColorLike, ColorLikes, VectorLike, VectorLikes } from '@use-gpu/core';
import type { TraitProps } from '@use-gpu/traits';

import { combine, shouldEqual, sameShallow } from '@use-gpu/traits/live';
import { memo, use } from '@use-gpu/live';

import { InnerFace, FaceProps } from './face';
import { InnerLine, LineProps } from './line';

import {
  FaceTrait,
  ROPTrait,
  StrokeTrait,
  ZIndexTrait,
} from '../traits';

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const Traits = combine(
  FaceTrait,
  ROPTrait,
  StrokeTrait,
  ZIndexTrait,
);

export type PolygonProps = TraitProps<typeof Traits> & {
  positions: VectorLike | VectorLikes | VectorLikes[] | VectorLikes[][],
} & Pick<FaceProps,
    'id' | 'ids' |
    'lookup' | 'lookups'
  > &
  Pick<LineProps,
    'depth' |
    'width' | 'widths'
  > & {
    fill?: ColorLike | ColorLikes,
    fills?: ColorLikes,
    stroke?: ColorLike | ColorLikes,
    strokes?: ColorLikes,
  };

export const Polygon: LiveComponent<PolygonProps> = memo((props) => {
  const {width, widths, fill, fills, stroke, strokes} = props;
  return [
    fill ?? fills ? use(InnerFace, {...props, color: fill, colors: fills, concave: true}) : null,
    stroke ?? strokes ? use(InnerLine, {...props, color: stroke, colors: strokes, loop: true, width, widths}) : null,
  ];
}, shouldEqual({
  fill: sameShallow(),
  stroke: sameShallow(),
}), 'Polygon');
