import type { LC, LiveElement, PropsWithChildren } from '@use-gpu/live';
import type { MatrixRefs, VariantContextProps, VirtualDraw } from '@use-gpu/workbench';

import { gather, provide, unquote, use, yeet, useCallback, useHooks, useRef } from '@use-gpu/live'
import {
  On,
  PassReconciler,
  TransformContext,
  VariantContext,
  useMatrixContext,
  useMatrixTransform,
  useVariantContext,
} from '@use-gpu/workbench';
import { QueueReconciler, useInspectHoverable } from '@use-gpu/frame';

import { mat3, mat4 } from 'gl-matrix';

const {reconcile, quote} = PassReconciler;
const {signal} = QueueReconciler;

const NO_MATRIX = mat4.create();
const BATCHED_VARIANTS: VariantContextProps = () => DeferBatch;

export type BatchProps = PropsWithChildren<{
  then?: (batch: LiveElement) => LiveElement,
}>;

export type RenderBatchProps = {
  draws: VirtualDraw[],
  refs: MatrixRefs,
};

/** Gather up draws so they can be re-used in multiple passes */
export const Batch: LC<BatchProps> = (props: BatchProps) => {
  const {children, then} = props;

  // Reserve a matrix transform for use later.
  // Non-linear transforms must be sealed into the render batch.
  const [xform, refs] = useMatrixTransform();

  // Use PassReconciler to collect the original VirtualDraws
  // (VariantContext is a no-op that just yeets via DeferBatch below)
  return (
    reconcile(
      quote(
        gather(
          unquote(
            provide(TransformContext, xform,
              provide(VariantContext, BATCHED_VARIANTS, children)
            )
          ),
          (draws: VirtualDraw[]) => {
            const el = use(RenderBatch, {draws, refs});
            return then ? then(el) : yeet(el);
          },
        )
      )
    )
  );
};

const DeferBatch: LC<VirtualDraw> = (props: VirtualDraw) => {
  return yeet(props);
};

export const RenderBatch: LC<RenderBatchProps> = (props: RenderBatchProps) => {
  const {draws, refs} = props;

  const matrix = useMatrixContext() ?? NO_MATRIX;
  const matrixRef = useRef(matrix);
  matrixRef.current = matrix;

  const hovered = useInspectHoverable();
  const useVariants = useVariantContext();

  const render = useCallback(() => {
    const {current: matrix} = matrixRef;
    refs.matrix.current = matrix;
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    mat3.normalFromMat4(refs.normalMatrix.current!, matrix);
  }, [matrixRef, refs]);

  const els = useHooks(() => {
    return quote(draws.flatMap(draw => {
      const variants = useVariants(draw, hovered);

      if (Array.isArray(variants)) {
        if (variants.length === 1) {
          const [component] = variants;
          return use(component, draw);
        }
        return variants.map(component => use(component, draw));
      }
      else if (variants) {
        const component = variants;
        return use(component, draw);
      }
    }));
  }, [draws, hovered, useVariants]);

  return [
    signal(),
    use(On, {render}),
    els,
  ];
};
