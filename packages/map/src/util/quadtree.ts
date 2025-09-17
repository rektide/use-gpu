import { Update, patch, $apply, $set } from '@use-gpu/state';

export type QuadTreeNode<T> = {
  key: number,

  x: number,
  y: number,
  zoom: number,

  data: T,

  nodes: QuadTreeNodes<T>,
};

export type QuadTreeNodes<T> = [QuadTreeNode<T> | null] | null;

export const gatherQuadTree = <T>(
  node: QuadTreeNode<T> | null,
  shouldSplit: (node: QuadTreeNode<T>) => boolean,
): [
  QuadTreeNode<T>[],
  number[],
] => {
  const visibles: QuadTreeNode<T>[] = [];
  const missing: number[] = [];
  
  const queue = [];
  if (node) queue.push(node);
  else missing.push(0);

  while (queue.length) {
    const next = queue.shift();
    const {nodes} = next;

    if (shouldSplit(next)) {
      if (next.nodes && next.nodes.indexOf(null) === -1) {
        queue.push(...next.nodes);
      }
      else {
        const x = next.x * 2;
        const y = next.y * 2;
        const zoom = next.zoom + 1;

        nodes?.[0] || missing.push(getQuadTreeKey(x, y, zoom));
        nodes?.[1] || missing.push(getQuadTreeKey(x + 1, y, zoom));
        nodes?.[2] || missing.push(getQuadTreeKey(x, y + 1, zoom));
        nodes?.[3] || missing.push(getQuadTreeKey(x + 1, y + 1, zoom));

        visibles.push(next);
      }
    }
    else {
      visibles.push(next);
    }
  }

  return [visibles, missing];
};

export const makeQuadTreeNode = <T>(key: number, data: T): QuadTreeNode<T> => {
  const [x, y, zoom] = parseQuadTreeKey(key);
  
  return {
    key,

    x,
    y,
    zoom,

    data,
    nodes: null,
  };
};

export const getQuadTreeKey = (x: number, y: number, zoom: number) => (zoom << 20) + (y << 10) + (x << 0);
export const parseQuadTreeKey = (v: number) => [v & 0x3FF, (v >> 10) & 0x3FF, (v >> 20) & 0x3FF];

export const getQuadTreeNodeIndex = (x: number, y: number) => (x & 1) + ((y & 1) << 1);

export const $addNode = <T>(node: QuadTreeNode<T>) => {
  // eslint-disable-next-line prefer-const
  let {x, y, zoom} = node;

  let op = $set(node);
  for (let z = zoom - 1; z >= 0; --z, x = x >>> 1, y = y >>> 1) {
    const index = getQuadTreeNodeIndex(x, y);
    op = {nodes: $upsert(index, op)};
  }

  return op;
};

export const $upsert = <T>(index: number, op: Update<QuadTreeNode<T>>): Update<QuadTreeNode<T>> => {
  return $apply((nodes: QuadTreeNodes<T>) => {
    if (nodes === undefined) throw new Error("Insert at undefined node");
    if (Array.isArray(nodes)) return patch(nodes, {[index]: op});
    
    const list = [null, null, null, null];
    list[index] = patch(null, op);
    return list;
  });
};
