import type { LiveComponent } from '@use-gpu/live';
import type { TraitProps } from '@use-gpu/traits/live';

import { makeUseTrait, combine, trait, shouldEqual, sameShallow } from '@use-gpu/traits/live';
import { memo, use, useMemo } from '@use-gpu/live';
import { parseNumber, parsePosition, parseIntegerPositive } from '@use-gpu/parse';
import { useRangeContext } from '@use-gpu/frame';

import { Arrow } from './arrow';
import { Line } from './line';
import { vec2 } from 'gl-matrix';

import {
  ArrowTrait,
  AxisTrait,
  DirectedTrait,
  LineTrait,
  LoopTrait,
  ColorTrait,
  ROPTrait,
} from '../traits';

const Traits = combine(
  ArrowTrait,
  AxisTrait,
  DirectedTrait,
  LineTrait,
  LoopTrait,
  ColorTrait,
  ROPTrait,
  trait({
    origin: parsePosition,
    detail: parseIntegerPositive,
    id: parseNumber,
    lookup: parseNumber,
  })
);

const useTraits = makeUseTrait(Traits);

export type AxisProps = TraitProps<typeof Traits>;

export const Axis: LiveComponent<AxisProps> = memo((props) => {
  const parsed = useTraits(props);

  const {
    axis, range,
    start, end,
    origin,
    ...flags
  } = parsed;

  const parentRange = useRangeContext();
  const r = range ?? parentRange[axis];

  const positions = useMemo(() => {
    const start = vec2.clone(origin);
    const end = vec2.create();
    const min = r[0];
    const max = r[1];
    start[axis] = min;
    end[axis] = max;
    return [[start, end]];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r[0], r[1], origin[0], origin[1], axis]);

  return useMemo(() => (
    use(start || end ? Arrow : Line, {
      positions,
      start,
      end,
      ...flags,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [start, end, positions, origin, r, ...Object.values(flags)]);
}, shouldEqual({
  origin: sameShallow(),
  range: sameShallow(sameShallow()),
}), 'Axis');
