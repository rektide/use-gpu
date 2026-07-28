import type { GenericRenderContext } from '../types';
import { makeContext, useContext, useNoContext } from '@use-gpu/live';

export const RenderContext = makeContext<GenericRenderContext>(undefined, 'RenderContext');

export const useRenderContext = () => useContext(RenderContext);
export const useNoRenderContext = () => useNoContext(RenderContext);
