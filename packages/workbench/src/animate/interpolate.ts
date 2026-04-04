import type { EaseType, EaseTypeImpl } from './types';

import { EaseNumber } from './ease/number';
import { EaseAngle } from './ease/angle';
import { EaseQuat } from './ease/quat';
import { EaseMat4 } from './ease/mat4';

export { clone as cloneLerpable, copy as copyLerpable } from './ease/zip';

export const EaseTypes: Record<EaseType, EaseTypeImpl<any>> = {
  number: EaseNumber,
  angle: EaseAngle,
  quat: EaseQuat,
  mat4: EaseMat4,
};
