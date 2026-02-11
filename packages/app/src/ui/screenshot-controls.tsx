import React from 'react';
import type { LC } from '@use-gpu/live';

import { use, fragment } from '@use-gpu/live';
import { HTML } from '@use-gpu/react';

const STYLE = {
  position: 'absolute',

  left: 0,
  bottom: 0,

  width: '150px',
  padding: '20px',
  background: 'rgba(0, 0, 0, .75)',
};

type ScreenshotControlsProps = {
  container?: Element | null,
  onSnap: () => void,
};

export const ScreenshotControls: LC<ScreenshotControlsProps> = (props: ScreenshotControlsProps) => {
  const {container, onSnap} = props;

  return fragment([
    use(HTML, {
      container,
      style: STYLE,
      children: (<>
        <button onClick={onSnap}>Save Screenshot</button>
      </>)
    }),
  ]);
}
