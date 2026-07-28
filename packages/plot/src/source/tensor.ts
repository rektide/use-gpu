import { Tensor as T } from '@use-gpu/frame';
import { deprecated } from '@use-gpu/live';

export const Tensor = deprecated(T, "Tensor", "@use-gpu/frame::Tensor");

