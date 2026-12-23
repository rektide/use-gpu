import type { LC, LiveElement } from '@use-gpu/live';
import type { StorageSource, TextureSource, TypedArray } from '@use-gpu/core';

import { incrementVersion, memo, yeet, useRef, useResource, useState } from '@use-gpu/live';

import { useReadbackStorage } from '../hooks/useReadbackStorage';
import { useReadbackTexture } from '../hooks/useReadbackTexture';

export type ReadbackProps = {
  source?: StorageSource | TextureSource,
  sources?: (StorageSource | TextureSource)[],
  then?: (...data: TypedArray[]) => LiveElement,

  buffers?: number,
  once?: boolean,

  shouldDispatch?: () => boolean | number | undefined,
  onDispatch?: () => void,
};

export const Readback: LC<ReadbackProps> = memo((props: ReadbackProps) => {
  const {
    source,
    sources,
    then,
    buffers,
    once,
    shouldDispatch,
    onDispatch,
  } = props;

  let dispatchVersion: number | null = null;
  let dispatched = false;
  let read = false;

  const cancelledRef = useRef<boolean>(false);
  useResource((dispose) => dispose(() => cancelledRef.current = true));

  const lastRenderRef = useRef<LiveElement>(null);
  const stalledRef = useRef<boolean>(false);
  const [retry, setRetry] = useState(0);

  const resolvedSources = sources ? sources : source ? [source] : [];
  const readbacks = resolvedSources.map(source =>
    (source as any).texture ? useReadbackTexture(source as TextureSource, buffers) : useReadbackStorage(source as StorageSource, buffers)
  );

  return yeet({
    post: () => {
      const {current: cancelled} = cancelledRef;
      if (cancelled) return null;
      dispatched = false;

      if (once && read) return null;

      if (shouldDispatch) {
        const d = shouldDispatch();
        if (d === false) return null;
        if (typeof d === 'number') {
          if (dispatchVersion === d) return null;
          dispatchVersion = d;
        }
      }
      onDispatch?.();
      dispatched = true;

      const commands = readbacks.map(r => r.dispatchCopy()).filter(r => !!r);
      if (commands.length < readbacks.length) stalledRef.current = true;
      return commands;
    },
    readback: async () => {
      const {current: cancelled} = cancelledRef;
      const {current: lastRender} = lastRenderRef;

      if (cancelled) return null;
      if (!dispatched) return lastRender;

      read = true;
      const data = await Promise.all(readbacks.map(r => r.asyncRead()));

      const {current: stalled} = stalledRef;
      if (stalled) {
        stalledRef.current = false;
        setRetry(incrementVersion);
      }

      const hasNull = !data || data.some(d => d == null);
      if (hasNull) return lastRender;

      return then ? (lastRenderRef.current = then(...data as TypedArray[])) : null;
    },
  });
}, 'Readback');
