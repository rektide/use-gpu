import type { LiveContext } from '@use-gpu/live';
import type { CanvasRenderContext } from '../types/canvas';
import { useContext, useNoContext } from '@use-gpu/live';
import { RenderContext as GenericRenderContext } from '@use-gpu/frame';

export const RenderContext = GenericRenderContext as LiveContext<CanvasRenderContext>;

export const useRenderContext = () => useContext(RenderContext);
export const useNoRenderContext = () => useNoContext(RenderContext);
