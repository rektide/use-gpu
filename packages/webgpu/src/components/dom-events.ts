import type { LiveComponent } from '@use-gpu/live';

import { memo } from '@use-gpu/live';
import { DOMEvents as GenericDOMEvents, DOMEventsProps } from '@use-gpu/frame';
import { usePickingContext } from '@use-gpu/workbench';

export const DOMEvents: LiveComponent<DOMEventsProps> = memo((props: DOMEventsProps) => {

  // Read ID from picking buffer
  const pickingContext = usePickingContext();
  const pickPoint = pickingContext?.samplePoint;

  return GenericDOMEvents({...props, pickPoint} as DOMEventsProps);
}, 'DOMEvents');
