import { makeContext, useContext, useNoContext } from '@use-gpu/live';
import { mat3 } from 'gl-matrix';

export type MatrixContextProps = mat3 | null;

export const MatrixContext = makeContext<MatrixContextProps>(null, 'MatrixContext');

export const useMatrixContext = () => useContext(MatrixContext);
export const useNoMatrixContext = () => useNoContext(MatrixContext);
