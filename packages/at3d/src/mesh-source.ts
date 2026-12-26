import type { CapturedMesh, CapturedMeshSource } from "./glb";

// Interrupt a pending pull, even when the producer doesn't observe the signal.
// A listener per pull avoids retaining one Promise.race handler per mesh.
function interruptible<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  let abort: () => void;
  return new Promise<T>((resolve, reject) => {
    abort = () => reject(signal.reason);
    pending.then(resolve, reject);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort);
  }).finally(() => signal.removeEventListener("abort", abort));
}

/** Visit in order, taking a snapshot before the producer can reuse its buffers. */
export async function consumeMeshes(
  source: CapturedMeshSource,
  visit: (mesh: CapturedMesh) => void | Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted();
  const iterator =
    Symbol.asyncIterator in source ? source[Symbol.asyncIterator]() : source[Symbol.iterator]();
  try {
    for (;;) {
      signal?.throwIfAborted();
      // Keep array and sync generator consumption synchronous unless the visitor yields.
      const pull = iterator.next();
      const step = "then" in pull ? await (signal ? interruptible(pull, signal) : pull) : pull;
      signal?.throwIfAborted();
      if (step.done) return;
      const pause = visit(step.value);
      if (pause) await pause;
    }
  } catch (error) {
    // Preserve the original failure, as with IteratorClose. Native async generators
    // queue return() behind next(), so cancellation must not wait for a stuck pull.
    const close = async () => iterator.return?.();
    const closing = close().catch(() => {});
    if (!signal?.aborted) await closing;
    throw error;
  }
}
