import type { LC } from '@use-gpu/live';
import type { CPUGeometry, StorageSource, LambdaSource } from '@use-gpu/core';
import type { FetchAPIOptions } from '@use-gpu/workbench';
import type { DistanceLODNode, MVTStyleSheet, QuadTreeKey, QuadTreeNode, QuadTreeLODStrategy } from './types';

import { adjustSchema, toDataBounds } from '@use-gpu/core';
import { use, fragment, useResource } from '@use-gpu/live';
import { AABBHelper, Data, PointLayer, LineLayer, FaceLayer, LabelLayer, SDFFontProvider, POINT_SCHEMA, LINE_SCHEMA, FACE_SCHEMA, LABEL_SCHEMA } from '@use-gpu/workbench';

import { useTileContext } from './providers/tile-provider';
import { useMVTStyleContext } from './providers/mvt-style-provider';

import { QuadTree } from './quadtree';
import { MVTAggregates } from './util/mvtile';

import { makeDispatch } from './worker/dispatch';

const POS = {positions: 'vec2<f32>'};
const SCHEMAS = {
  point: adjustSchema(POINT_SCHEMA, POS),
  line:  adjustSchema(LINE_SCHEMA, POS),
  face:  adjustSchema(FACE_SCHEMA, POS),
  label:  adjustSchema(LABEL_SCHEMA, POS),
};

//const URLS = new Set();

export type MVTilesProps = {
  locale?: string | null,
  strategy?: QuadTreeLODStrategy<MVTileData>,
  minTesselate?: number,
  maxFetches?: number,
  maxCached?: number,
  flipY?: boolean,
  debug?: boolean,
};

export type MVTileData = DistanceLODNode & {
  point?: CPUGeometry,
  line?: CPUGeometry,
  ring?: CPUGeometry,
  face?: CPUGeometry,
};

type TileWorker = {
  loadMVT: (
    x: number,
    y: number,
    zoom: number,
    url: string,
    options: FetchAPIOptions,
    styles: MVTStyleSheet,
    tesselate?: number,
    flipY?: boolean,
  ) => Promise<MVTAggregates>,
};

export const MVTiles: LC<MVTilesProps> = (props: MVTilesProps) => {
  const {
    locale,
    strategy,
    minTesselate = 0,
    maxFetches = 16,
    maxCached = Infinity,
    flipY = false,
    debug = false,
  } = props;

  const styles = useMVTStyleContext();
  const {getMVT} = useTileContext();

  const worker = useResource((dispose) => {
    const worker = makeDispatch<TileWorker>(
      () => new Worker(new URL('./worker/worker.js', import.meta.url)),
    );
    dispose(worker.terminate);
    return worker;
  });
  
  const fetchTile = async ({x, y, zoom}: QuadTreeKey) => {
    const {url, options} = getMVT(x, y, zoom);
    const tesselate = minTesselate - zoom;

    //URLS.add(url);

    const s = Math.pow(2, 1 - zoom);
    const box = {
      min: [-1 + x * s, -1 + y * s, 0],
      max: [-1 + (x + 1) * s, -1 + (y + 1) * s, 0],
    };

    if (flipY) [box.min[1], box.max[1]] = [-box.max[1], -box.min[1]];

    const bounds = toDataBounds(box);

    const data = await worker.loadMVT(
      x, y, zoom, url, options, styles, locale, tesselate, flipY,
    );

    return {...data, bounds};
  };
  
  const renderTile = ({key, data}: QuadTreeNode<MVTileData>) => {
    const out = [];

    if (debug) {
      out.push(use(AABBHelper, {
        min: data.bounds.min,
        max: data.bounds.max,
        color: [1, 0.8, 0.2, 0.5],
        mode: 'transparent',
        width: 2,
      }));
    };

    if (data.point) {
      out.push(use(Data, {
        immutable: true,
        data: data.point.attributes,
        schema: SCHEMAS.point,
        render: (props: Record<string, StorageSource | LambdaSource>) => use(PointLayer, props),
      }));
    }
    if (data.line) {
      out.push(use(Data, {
        immutable: true,
        data: data.line.attributes,
        schema: SCHEMAS.line,
        render: (props: Record<string, StorageSource | LambdaSource>) => use(LineLayer, props),
      }));
    }
    if (data.ring) {
      out.push(use(Data, {
        immutable: true,
        data: data.ring.attributes,
        schema: SCHEMAS.line,
        render: (props: Record<string, StorageSource | LambdaSource>) => use(LineLayer, props),
      }));
    }
    if (data.face) {
      out.push(use(Data, {
        immutable: true,
        data: data.face.attributes,
        schema: SCHEMAS.face,
        render: (props: Record<string, StorageSource | LambdaSource>) => use(FaceLayer, props),
      }));
    }
    if (data.label) {
      out.push(use(Data, {
        immutable: true,
        data: data.label.attributes,
        schema: SCHEMAS.label,
        render: (props: Record<string, StorageSource | LambdaSource>) => use(LabelLayer, {
          ...props,
          detail: 32,
          labels: data.label.attributes.labels,
        }),
      }));
    }
    return fragment(out, key);
  };
  
  return (
    use(SDFFontProvider, {
      children: (
        use(QuadTree, {
          strategy,
          maxFetches,
          maxCached,
          fetch: fetchTile,
          render: renderTile,
        })
      ),
    })
  );
};

//setInterval(() => console.log(JSON.stringify([...URLS.values()])), 10000);
