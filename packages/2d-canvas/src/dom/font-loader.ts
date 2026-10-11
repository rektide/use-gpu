import type { LC } from '@use-gpu/live';

import { memo, useOne, useResource, useState } from '@use-gpu/live';
import { QueueReconciler } from '@use-gpu/frame';

const {signal} = QueueReconciler;

export const FontLoader: LC = memo(() => {
  const [version, setVersion] = useState(0);

  useResource(() => {
    document.fonts.ready.then(() => {
      setTimeout(() => setVersion(v => v + 1));
    });
  }, []);

  return useOne(() => signal(), version);
}, 'FontLoader');
