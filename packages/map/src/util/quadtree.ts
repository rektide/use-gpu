import { Update, $apply, $set } from '@use-gpu/state';

export type QuadTreeNode<T> = {
  key: number,

  x: number,
  y: number,
  zoom: number,

  data: T,

  nodes: QuadTreeNodes<T>,
};

export type QuadTreeNodes<T> = [QuadTreeNode<T> | null] | null;

export const makeQuadTreeNode = <T>(key: number, data: T): QuadTreeNode<T> => {
  const [x, y, zoom] = parseQuadTreeKey(key);
  
  return {
    key,

    x: 0,
    y: 0,
    zoom: 0,

    data,
    nodes: null,
  };
};

export const getQuadTreeKey = (x: number, y: number, zoom: number) => (zoom << 20) + (y << 10) + (x << 0);
export const parseQuadTreeKey = (v: number) => [v & 0x3FF, (v >> 10) & 0x3FF, (v >> 20) & 0x3FF];

export const getQuadTreeUpKey = (x: number, y: number, zoom: number) => getKey(x >> 1, y >> 1, zoom - 1);
export const getQuadTreeNodeIndex = (x: number, y: number) => (x & 1) + (y & 1) << 1;

export const $addNode = <T>(key: number, data: T) => {
  const node = makeQuadTreeNode(key, data);

  let op = $set(node);
  let [x, y, zoom] = node;
  for (let z = zoom - 1; z > 0; --z) {
    const index = getQuadTreeNodeIndex(x, y);
    op = {nodes: $upsert(index, op)};
  }

  return op;
};

export const $upsert = <T>(index: number, op: Update<QuadTreeNode<T>>): Update<QuadTreeNode<T>> => {
  return $apply((nodes: QuadTreeNodes<T>) => {
    const index = getQuadTreeNodeIndex(x, y);
    if (nodes) return {nodes: {[index]: op}};
    
    const list = [null, null, null, null];
    list[index] = patch(null, op);
    return {nodes: list};
  });
};


const DATA = {data: true};
let tree = null;

console.log({tree});

tree = patch(tree, $addNode(0, DATA));

console.log({tree});
