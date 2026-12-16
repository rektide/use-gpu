import React from 'react';
import type { LC, LiveElement } from '@use-gpu/live';

import { use, fragment, incrementVersion, useState } from '@use-gpu/live';
import { HTML } from '@use-gpu/react';

import { Row } from './widgets/flex';

const STYLE = {
  position: 'absolute',

  left: 0,

  bottom: 0,
  width: '280px',
  padding: '20px',
  background: 'rgba(0, 0, 0, .75)',
};

type AnimatedDataControlsProps = {
  container?: Element | null,
  children?: ({version}: {
    version: number,
  }) => LiveElement
};

export const AnimatedDataControls: LC<AnimatedDataControlsProps> = (props: AnimatedDataControlsProps) => {
  const {container, children} = props;

  const [version, setVersion] = useState(0);

  return fragment([
    children ? children({version}) : null,
    use(HTML, {
      container,
      style: STYLE,
      children: (<>
        <div>
          <label>
            <div>
              <Row>
                <button onClick={() => setVersion(incrementVersion)}>Animate data</button>
              </Row>
            </div>
          </label>
        </div>
      </>)
    }),
  ]);
}
