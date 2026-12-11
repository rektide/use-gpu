/**
 * `<At3dObject>` — semantic grouping marker for `<At3dCapture>`.
 *
 * Any Use.GPU draws rendered inside `<At3dObject name="..." rkey="...">` are
 * grouped into a single `app.at3d.model` `.glb` asset when captured, while
 * remaining 100% transparent to live rendering.
 */

import type { LC, PropsWithChildren } from '@use-gpu/live';
import { makeContext, provide, useContext, useMemo } from '@use-gpu/live';

import type { CaptureGroupMeta } from './assemble';

export const CaptureGroupContext = makeContext<CaptureGroupMeta | null>(
  null,
  'At3dCaptureGroupContext',
);

export const useCaptureGroupContext = () => useContext(CaptureGroupContext);

export type At3dObjectProps = PropsWithChildren<{
  /** Display name for the exported `app.at3d.model` and scene object. */
  name: string;
  /** Optional record key (`rkey`) for `at://<did>/app.at3d.model/<rkey>`. */
  rkey?: string;
}>;

export const At3dObject: LC<At3dObjectProps> = (props: At3dObjectProps) => {
  const { name, rkey, children } = props;

  const group = useMemo<CaptureGroupMeta>(
    () => ({ name, ...(rkey ? { rkey } : {}) }),
    [name, rkey],
  );

  return provide(CaptureGroupContext, group, children);
};
