import React from 'react';
import type { LC, LiveElement } from '@use-gpu/live';

import { use, fragment, useState } from '@use-gpu/live';
import { HTML } from '@use-gpu/react';

import { Slider } from './widgets/slider';
import { Row } from './widgets/flex';

const STYLE = {
  position: 'absolute',

  left: 0,
  //left: '50%',
  //marginLeft: '-100px',

  bottom: 0,
  width: '280px',
  padding: '20px',
  background: 'rgba(0, 0, 0, .75)',
};

type DollyControlsProps = {
  container?: Element | null,
  children?: ({dolly}: {
    dolly: number,
  }) => LiveElement
};

export const DollyControls: LC<DollyControlsProps> = (props: DollyControlsProps) => {
  const {container, children} = props;

  const [dolly, setDolly] = useState(1);

  return fragment([
    children ? children({dolly}) : null,
    use(HTML, {
      container,
      style: STYLE,
      children: (<>
        <div>
          <label>
            <div>
              <Row>
                <div style={{ width: 100 }}>Dolly Zoom</div>
                <Slider min={0} max={1} value={dolly} step={0.01} onChange={setDolly} />
              </Row>
            </div>
          </label>
        </div>
      </>)
    }),
  ]);
}
