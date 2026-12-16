import React from 'react';
import type { LC, LiveElement } from '@use-gpu/live';

import { use, fragment, useState } from '@use-gpu/live';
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

type ScissorControlsProps = {
  container?: Element | null,
  children?: ({shadowScissor}: {
    shadowScissor: boolean,
  }) => LiveElement
};

export const ScissorControls: LC<ScissorControlsProps> = (props: ScissorControlsProps) => {
  const {container, children} = props;

  const [shadowScissor, setShadowScissor] = useState(false);

  return fragment([
    children ? children({shadowScissor}) : null,
    use(HTML, {
      container,
      style: STYLE,
      children: (<>
        <div>
          <label>
            <div>
              <Row>
                <label><input type="checkbox" checked={shadowScissor} onChange={(e) => setShadowScissor(e.target.checked)} /> Apply scissor to shadows</label>
              </Row>
            </div>
          </label>
        </div>
      </>)
    }),
  ]);
}
