import { Sampler as S, Tensor as T } from '@use-gpu/frame';
import { deprecated } from '@use-gpu/live';

/** @hidden */
export const Sampler = deprecated(S, "Sampler", "@use-gpu/frame::Sampler");

/** @hidden */
export const Tensor = deprecated(T, "Tensor", "@use-gpu/frame::Tensor");

