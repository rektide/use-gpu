import type { Alignment } from '../types';

import { makeTuples } from '@use-gpu/core';
import { getAlignmentSpacing } from './util';

const sqr = (x: number) => x * x;
const reducer = <T>(xs: T[], s: number, e: number, fn: (a: T, b: T, i: number) => T, initial: T) => {
  let accum = initial;
  for (let i = s; i < e; ++i) {
    accum = fn(accum, xs[i], i);
  }
  return accum;
}; 

/*
 Alignment

    Word   word-word   word   word
    [  ]   [   |   ]   [  ]   [  ]
<-->    <->         <->    <-> x count
lead    gap         gap    gap

*/

type InlineReduce = (
  start: number,
  end: number,
  gap: number,
  lead: number,
  count: number,
  cross: number,
  ascent: number,
  descent: number,
  xHeight: number,
  index: number,
) => void;

/*
  Line metrics
                                                              ^
                                         __                   |
  \    /                                          ^           |
   \  /                                  __       |           |
    \/  \  / \  /        \  / \  / \  /     ^     |base       |
    /\   \/   \/          \/   \/   \/      |     |           |cross
   /  \  /\   /\          /\   /\   /\      |xH   |           |
  /    \/  \ /  \        /  \ /  \ /  \  __ v     v           |
                                                  ^           |
 |              |      |                          |descent    |
 <----advance---------->                 __       v           |
                <-trim->                                      |
                                                              v

 <-----------------main--------------->
*/

type InlineCursor = {
  push: (
    advance: number,
    trim: number,
    hard: number,
    cross: number,
    base: number,
    descent: number,
    xHeight: number,
  ) => void;
  flush: (x: number) => void,
  gather: (reduce: InlineReduce) => Float32Array,
};

// Layout cursor for putting inline items on lines, with line wrapping, alignment and justification.
export const makeInlineCursor = (
  max: number,
  align: Alignment,
  even?: boolean,
): InlineCursor => {

  //console.log('-=-')

  let spanCount = 0;
  let spanAdvance = 0;
  let spanTrim = 0;
  let spanCross = 0;
  let spanAscent = 0;
  let spanDescent = 0;
  let spanXHeight = 0;

  let start: number = 0;
  let end: number = 0;

  let chunkAdvance = 0;
  let chunkIndex = 0;
  let chunkCross = 0;

  const rows: number[] = [];
  const sizes: number[] = [];
  let index = 0;

  const push = (
    advance: number,
    trim: number,
    hard: number,
    cross: number,
    ascent: number,
    descent: number,
    xHeight: number,
  ) => {
    if (max > 0 && (spanAdvance + advance - trim > max)) {
      if (!spanTrim) spanCount++;

      flush(0);
      start = index;
    }

    end = index + 1;

    if (hard) {
      spanCount++;
    }
    else if (trim) {
      spanCount++;
    }

    spanAdvance += advance;
    spanCross = Math.max(spanCross, cross);
    spanAscent = Math.max(spanAscent, ascent);
    spanDescent = Math.max(spanDescent, descent);
    spanXHeight = Math.max(spanXHeight, xHeight);
    spanTrim = trim;

    if (hard) {
      flush(hard);
      start = end;
    }

    index++;
  };

  const flush = (hard: number) => {
    const n = end > start;
    if (n) {
      const spanSize = spanAdvance - spanTrim;
      chunkAdvance = Math.max(chunkAdvance, spanSize);

      //console.log({start, end, hard, spanSize, spanCount})

      rows.push(start, end, hard, spanSize, spanCount, spanCross, spanAscent, spanDescent, spanXHeight, chunkIndex);
      chunkCross += spanCross;
    }

    spanCount = 0;
    spanAdvance = 0;
    spanTrim = 0;
    spanCross = 0;
    spanAscent = 0;
    spanDescent = 0;

    if (hard === 2) {
      chunkIndex++;
      sizes.push(chunkAdvance, chunkCross);

      chunkAdvance = 0;
      chunkCross = 0;
    }
  };

  const gather = (reduce: InlineReduce) => {
    spanCount++;
    flush(2);

    const s = makeTuples(sizes, 2);
    const r = makeTuples(rows, 10);
    r.iterate((
      start: number,
      end: number,
      hard: number,
      advance: number,
      count: number,
      cross: number,
      ascent: number,
      descent: number,
      xHeight: number,
      index: number,
    ) => {
      let slack;
      if (even) {
        slack = (Math.floor((max || s.get(index, 0)) / 2) - Math.floor(advance / 2)) * 2;
      } else {
        slack = (max || s.get(index, 0)) - advance;
      }
      const [gap, lead] = getAlignmentSpacing(slack, count, !!hard, align);
      reduce(start, end, gap, lead, count, cross, ascent, descent, xHeight, index);
    });

    return new Float32Array(sizes);
  };

  return { push, flush, gather };
}

const makeInlineSpan = (start: number = 0, end: number = start): InlineSpan => ({
  start,
  end,
  advance: 0,
});

type InlineOption = {
  space: number,
  span: InlineSpan,
  spans: InlineSpan[],
};

type InlineSpan = {
  start: number,
  end: number,
  advance: number,
};

// Layout cursor for putting inline items on lines, with line wrapping, alignment and justification.
export const makeInlineBalancedCursor = (
  max: number,
  align: Alignment,
  even?: boolean,
): InlineCursor => {
  
  //console.log('---')

  let chunkAdvance = 0;
  let chunkIndex = 0;
  let chunkCross = 0;
  
  const candidates: InlineOption[] = [];
  candidates.push({ space: 0, spans: [], span: makeInlineSpan() });

  const open: InlineOption[] = [];
  const options: InlineOption[] = [];
  
  const advances: number[] = [];
  const trims: number[] = [];

  const crosses: number[] = [];
  const ascents: number[] = [];
  const descents: number[] = [];
  const xHeights: number[] = [];

  const rows: number[] = [];
  const sizes: number[] = [];
  let index = 0;

  const push = (
    advance: number,
    trim: number,
    hard: number,
    cross: number,
    ascent: number,
    descent: number,
    xHeight: number,
  ) => {
    advances.push(advance);
    trims.push(trim);

    crosses.push(cross);
    ascents.push(ascent);
    descents.push(descent);
    xHeights.push(xHeight);

    open.length = 0;
    options.length = 0;

    const addOption = (ref: InlineOption, space: number, s: InlineSpan = ref.span, open?: boolean) => {
      const index = options.findIndex(o => (open ? s.start : s.end) === o.span.end);
      if (index !== -1) {
        const o = options[index];
        if (space < o.space) {
          o.spans = ref.spans;
          o.space = space;
          o.span = s;
        }
      }
      else options.push({...ref, span: s, space});
    };

    for (const o of candidates) {
      if (canPushTo(o.span, advance, trim)) {
        pushTo(o.span, advance);
        open.push(o);
      }
      else {
        const t = trimOne(o.span);
        //console.log('opt', o.span.start, '->', o.span.end, ':', o.space, getSpace(o.span), '=', o.space + getSpace(o.span));
        addOption(o, o.space + getSpace(o.span));
        if (t) {
          //console.log('opt', t.start, '->', t.end, ':', o.space, getSpace(t), '=', o.space + getSpace(t));
          addOption(o, o.space + getSpace(t), t);
        }
      }
    }

    candidates.length = 0;
    if (options.length) {
      //console.log('>>', options.length);
      for (const o of open) {
        addOption(o, o.space, o.span, true);
      }
      for (const o of options) {
        const {space, span, spans} = o;

        if (span.end !== index + 1) {
          const s = makeInlineSpan(span.end, index + 1);
          s.advance = getAdvance(s);

          candidates.push({space, spans: [...spans, span], span: s});
        }
        else {
          candidates.push(o);
        }
      }
    }
    else {
      for (const o of open) candidates.push(o);
    }

    if (hard) {
      flush(hard);
    }

    index++;
  };

  const canPushTo = (
    span: InlineSpan,
    advance: number,
    trim: number,
  ) => {
    return !(max > 0 && (span.advance + advance - trim > max));
  };

  const pushTo = (
    span: InlineSpan,
    advance: number,
  ) => {
    span.end = index + 1;
    span.advance += advance;
  };
  
  const trimOne = (s: InlineSpan) => s.end - s.start > 1 && advances[s.end - 1] > trims[s.end - 1] ? ({
    start: s.start,
    end: s.end - 1,
    advance: s.advance - advances[s.end - 1],
  }) : null;

  const getAdvance = (span: InlineSpan) => advances.slice(span.start, span.end).reduce((a, b) => a + b, 0);

  const getSpace = (span: InlineSpan) => (max > 0)
    ? sqr(max - (span.advance - (span.end > span.start ? trims[span.end - 1] : 0)))
    : 0;

  const flush = (hard: number) => {
    
    // Prefer least open space for longer last lines
    candidates.sort((a, b) => {
      if (a.span.end - a.span.start < 2) return 1;
      if (b.span.end - b.span.start < 2) return -1;
      return (a.space - b.space);
    });
    const [option] = candidates;
    
    const {spans, span} = option;
    for (const s of spans) flushSpan(s, 0);
    flushSpan(span, hard);

    candidates.length = 0;
    candidates.push({ space: 0, spans: [], span: makeInlineSpan(span.end) });

    if (hard === 2) {
      chunkIndex++;
      sizes.push(chunkAdvance, chunkCross);

      chunkAdvance = 0;
      chunkCross = 0;
    }
  };

  const flushSpan = (s: InlineSpan, hard: number) => {
    const {start, end, advance} = s;
    if (end == start) return;
    if (end < start) throw new Error("! <<<");

    const trim = trims[end - 1]; 
    const spanSize = advance - trim;
    chunkAdvance = Math.max(chunkAdvance, spanSize);

    const max = (a: number, b: number) => Math.max(a, b);
    const isCountable = (t: number) => t != 0;

    const spanCount = reducer(trims, start, end, (a, trim) => a + +isCountable(trim), 0) + +!isCountable(trims[end - 1]);
    const spanCross = reducer(crosses, start, end, max, 0);
    const spanAscent = reducer(ascents, start, end, max, 0);
    const spanDescent = reducer(descents, start, end, max, 0);
    const spanXHeight = reducer(xHeights, start, end, max, 0);

    //console.log({start, end, hard, spanSize, spanCount})

    rows.push(start, end, hard, spanSize, spanCount, spanCross, spanAscent, spanDescent, spanXHeight, chunkIndex);
    chunkCross += spanCross;
  };

  const gather = (reduce: InlineReduce) => {
    flush(2);
    
    //console.log({advances, trims})
    
    const s = makeTuples(sizes, 2);
    const r = makeTuples(rows, 10);
    r.iterate((
      start: number,
      end: number,
      hard: number,
      advance: number,
      count: number,
      cross: number,
      ascent: number,
      descent: number,
      xHeight: number,
      index: number,
    ) => {
      let slack;
      if (even) {
        slack = (Math.floor((max || s.get(index, 0)) / 2) - Math.floor(advance / 2)) * 2;
      } else {
        slack = (max || s.get(index, 0)) - advance;
      }
      const [gap, lead] = getAlignmentSpacing(slack, count, !!hard, align);
      reduce(start, end, gap, lead, count, cross, ascent, descent, xHeight, index);
    });

    return new Float32Array(sizes);
  };

  return { push, flush, gather };
}

type FlexReduce = (
  sizes: number[],
  start: number,
  end: number,
  gap: number,
  lead: number,
) => void;

type FlexCursor = {
  push: (
    main: number,
    margin: number,
    gap: number,
    grow: number,
    shrink: number,
  ) => void;
  flush: (x: number) => void,
  gather: (reduce: FlexReduce) => number,
};

// Layout cursor for putting boxes on flex lines, with optional wrapping, grow/shrink, alignment and justification.
export const makeFlexCursor = (
  into: number | null,
  align: Alignment,
  wrap?: boolean,
): FlexCursor => {

  let spanMain = 0;
  let spanTrim = 0;
  let chunkMain = 0;

  let start: number = 0;
  let end: number = 0;

  const rows: number[] = [];
  const sizes: number[] = [];
  const grows: number[] = [];
  const shrinks: number[] = [];
  let index = 0;

  const push = (
    main: number,
    margin: number,
    gap: number,
    grow: number,
    shrink: number,
  ) => {
    if (into != null && wrap && (spanMain + main + margin > into)) {
      flush();
      start = index;
    }

    end = index + 1;

    spanMain += main + margin + gap;
    spanTrim  = gap;

    sizes.push(main);
    grows.push(grow);
    shrinks.push(shrink);

    index++;
  };

  const flush = () => {
    const n = end > start;
    if (n) {
      const spanSize = spanMain - spanTrim;
      chunkMain = Math.max(chunkMain, spanSize);

      // eslint-disable-next-line no-debugger
      if (Number.isNaN(chunkMain)) debugger;

      rows.push(start, end, spanSize);
    }

    spanMain = 0;
    spanTrim = 0;
  };

  const gather = (reduce: FlexReduce): number => {
    flush();

    const r = makeTuples(rows, 3);
    const l = r.length - 1;

    r.iterate((
      start: number,
      end: number,
      main: number,
      index: number,
    ) => {
      let slack = (into ?? chunkMain) - main;

      if (slack > 0 && growRow(slack, grows, sizes, start, end)) slack = 0;
      if (slack < 0 && shrinkRow(slack, shrinks, sizes, start, end)) slack = 0;

      const [gap, lead] = getAlignmentSpacing(slack, end - start, index === l, align);

      reduce(sizes, start, end, gap, lead);
    });

    return into ?? chunkMain;
  };

  return { push, flush, gather };
}


// Grow all applicable blocks in a row to add extra slack.
export const growRow = (slack: number, grow: number[], sizes: number[], start: number, end: number) => {
  let weight = 0;
  for (let i = start; i < end; ++i) if (grow[i] > 0) weight += grow[i];

  if (weight > 0) {
    for (let i = start; i < end; ++i) if (grow[i] > 0) {
      sizes[i] += slack * grow[i] / weight;
    }
    return true;
  }
  return false;
}

// Shrink all applicable blocks in a row to remove excess slack.
export const shrinkRow = (slack: number, shrink: number[], sizes: number[], start: number, end: number): boolean => {
  let weight = 0;
  for (let i = start; i < end; ++i) if (shrink[i]) weight += shrink[i] * sizes[i];

  if (weight > 0) {
    let negative = 0;
    for (let i = start; i < end; ++i) if (shrink[i] > 0 && sizes[i]) {
      sizes[i] += slack * shrink[i] * sizes[i] / weight;
      if (sizes[i] < 0) {
        negative += sizes[i];
        sizes[i] = 0;
      }
    }
    if (negative) {
      shrinkRow(negative, shrink, sizes, start, end);
    }
    return true;
  }
  return false;
}

