import type { LiveElement } from '@use-gpu/live';
import type { QuadTreeKey, QuadTreeLODStrategy } from './types';

import { fence, gather, keyed, memo, yeet, useAwait, useOne, useState } from '@use-gpu/live';
import { patch, toMurmur53, mixBits53 } from '@use-gpu/state';
import { useMatrixContext, useViewContext, usePerFrame, getRenderFunc } from '@use-gpu/workbench';

import { gatherQuadTree, makeQuadTreeNode, parseQuadTreeKey, $addNode, QuadTreeNode } from './util/quadtree';

const DEBUG = false;

export type QuadTreeProps<T> = {
  maxFetches?: number,

  strategy?: QuadTreeLODStrategy<T>,
  fetch: (node: QuadTreeKey) => T,
  render?: (node: QuadTreeNode<T>) => LiveElement,
  children?: (node: QuadTreeNode<T>) => LiveElement,
};

type QuadTreeTileLoaderProps = {
  k: number,
  fetch: (node: QuadTreeKey) => LiveElement,
};

//type QuadTreeTileRenderProps<T> = {
//  node: QuadTreeNode<T>,
//  render?: (node: QuadTreeNode<T>) => LiveElement,
//};

type JSXRender = (node: QuadTreeNode) => LiveElement;

export const QuadTree = <T>(props: QuadTreeProps<T>) => {
  const {
    strategy,
    fetch,
    maxFetches = 16,
  } = props;

  const parent = useMatrixContext();

  const {uniforms} = useViewContext();
  const render = getRenderFunc(props);
  
  const gatherTreeNode = (node: QuadTreeNode<any>) => strategy(uniforms, parent, node);

  // Cache user-supplied JSX to avoid any redundant re-rendering
  const jsxRenderCache = useOne(() => {
    const cache = new Map<number, LiveElement>();
    return (render: JSXRender) => (node: QuadTreeNode) => {
      const cached = cache.get(node.key);
      if (cached) return cached;

      const jsx = render(node);
      if (jsx.key == null) throw new Error("QuadTree render JSX must have key");
      cache.set(node.key, jsx);
      return jsx;
    };
  }, render);

  const loadJSX = (key: number) => keyed(QuadTreeTileLoader, key, {k: key, fetch});
  //const renderJSX = (node: QuadTreeNode<any>) => keyed(QuadTreeTileRender, node.key, {node, render});  
  const renderJSX = jsxRenderCache(render);

  const Run = () => {
    usePerFrame();

    const [tree, setTree] = useState(null);
    const [visibles, missing] = gatherQuadTree(tree, gatherTreeNode);

    const missingHash = toMurmur53(missing) + maxFetches;
    const fetches = useOne(() => missing.slice(0, maxFetches).map(loadJSX), missingHash);

    const visiblesHash = visibles.reduce((a, b) => mixBits53(a, b.key), 0);
    const rendered = useOne(() => visibles.map(renderJSX), visiblesHash);

    return [
      rendered,
      gather(fetches, (nodes: QuadTreeNode<any>[]) => {
        DEBUG && console.log('[QuadTree]', {visibles, missing, fetched: nodes});
        if (nodes.length) {
          setTree(tree => {
            for (const node of nodes) {
              const {x, y, zoom} = node;
              DEBUG && console.log('[QuadTree] Add node', x, y, zoom, node);
              tree = patch(tree, $addNode(node));
            }
            return tree;
          });
        }
      }),
    ];
  };

  return fence(null, Run);
};

//const QuadTreeTileRender = memo((props: QuadTreeTileRenderProps) => {
//  const {node, render} = props;
//  return render(node);
//}, 'QuadTreeTileRender');

const QuadTreeTileLoader = memo((props: QuadTreeTileLoaderProps) => {
  const {k, fetch} = props;

  const [value, error] = useAwait(async () => {
    const [x, y, zoom] = parseQuadTreeKey(k);
    DEBUG && console.log('[QuadTree] Load node', x, y, zoom);

    const data = await fetch({x, y, zoom});
    const node = makeQuadTreeNode(k, data);
    return node;
  }, [k, fetch]);
  
  if (error) console.error(error)
  
  return value ? yeet(value) : null;
}, 'QuadTreeTileLoader');
