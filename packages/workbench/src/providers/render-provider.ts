import type { LiveContext } from '@use-gpu/live';
import type { UseGPURenderContext } from '@use-gpu/core';
import { makeContext, useContext, useNoContext } from '@use-gpu/live';
import { RenderContext as GenericRenderContext } from '@use-gpu/frame';

export const RenderContext = GenericRenderContext as LiveContext<UseGPURenderContext>;

export const useRenderContext = () => useContext(RenderContext);
export const useNoRenderContext = () => useNoContext(RenderContext);
