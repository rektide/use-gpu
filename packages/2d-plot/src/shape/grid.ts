import type { LiveComponent } from '@use-gpu/live';
import type { ShaderModule } from '@use-gpu/shader';
import type { XY } from '@use-gpu/math';
import type { TraitProps } from '@use-gpu/traits';

import { makeUseTrait, optional, combine, trait, shouldEqual, sameShallow, useProp } from '@use-gpu/traits/live';
import { parseBoolean, parseNumber, parseIntegerPositive, parseAxis, parsePosition } from '@use-gpu/parse';
import { memo, use, fragment, useOne, useMemo } from '@use-gpu/live';
import { useRangeContext } from '@use-gpu/frame';

import { vec2 } from 'gl-matrix';

import { Line } from './line';
import { logarithmic, linear } from '../util/domain';

import {
  ColorTrait,
  GridTrait,
  LineTrait,
  ROPTrait,
  ScaleTrait,
} from '../traits';

const Traits = combine(
  ColorTrait,
  GridTrait,
  LineTrait,
  ROPTrait,
  trait({
    origin: parsePosition,
    id: parseNumber,
    lookup: parseNumber,
  }),
);

const useScaleTrait = makeUseTrait(ScaleTrait);
const useTraits = makeUseTrait(Traits);

const NO_POINT: XY = [0, 0];

type ScaleProps = TraitProps<typeof ScaleTrait>;

export type GridProps =
  TraitProps<typeof Traits>
& {
  first?: Partial<ScaleProps>,
  second?: Partial<ScaleProps>,
};

const NO_SCALE_PROPS: Partial<ScaleProps> = {};

export const Grid: LiveComponent<GridProps> = memo((props) => {
  const {
    axes, range,
    origin,
    ...flags
  } = useTraits(props);

  const first = useScaleTrait(props.first ?? NO_SCALE_PROPS);
  const second = useScaleTrait(props.second ?? NO_SCALE_PROPS);

  const parentRange = useRangeContext();

  const useGrid = (options: ScaleProps, index: number, other: number) => {
    const main  = parseAxis(axes[index]);
    const cross = parseAxis(axes[other]);

    const r = range?.[index] ?? parentRange[main];
    const r2 = range?.[other] ?? parentRange[cross];

    const values = useMemo(() => {
      const f = (options.mode === 'log') ? logarithmic : linear;
      return f(r[0], r[1], options);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [r[0], r[1], options]);

    // eslint-disable-next-line react-hooks/exhaustive-deps
    const lines = useMemo(() =>
      values.map(v => {
        const a = vec2.clone(origin);
        const b = vec2.clone(origin);
        a[main] = b[main] = v;
        a[cross] = r2[0];
        b[cross] = r2[1];
        return [a, b];
      })
    , [r[0], r[1], ...values as any]);
    return lines;
  };

  const firstPositions = useGrid(first as any, 0, 1);
  const secondPositions = useGrid(second as any, 1, 0);

  return useMemo(() => (
    fragment([
      props.first !== null ? use(Line, {
        positions: firstPositions,
        ...flags,
      }) : null,
      props.second !== null ? use(Line, {
        positions: secondPositions,
        ...flags,
      }) : null,
    ])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [firstPositions, secondPositions, props, ...Object.values(flags)]);
}, shouldEqual({
  first: sameShallow(),
  second: sameShallow(),
}), 'Grid');
