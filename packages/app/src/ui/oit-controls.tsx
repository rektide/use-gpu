import React from 'react';
import type { LC, LiveElement } from '@use-gpu/live';

import { use, fragment, useState } from '@use-gpu/live';
import { HTML } from '@use-gpu/react';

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

type OITControlsProps = {
  container?: Element | null,
  children?: ({light}: {
    light: number,
    showTexels: boolean,
  }) => LiveElement
};

export const OITControls: LC<OITControlsProps> = (props: OITControlsProps) => {
  const {container, children} = props;

  const [fresnel, setFresnel] = useState(true);

  return fragment([
    children ? children({fresnel}) : null,
    use(HTML, {
      container,
      style: STYLE,
      children: (<>
        <div>
          <label>
            <div>
              <Row>
                <label><input type="checkbox" checked={fresnel} onChange={(e) => setFresnel(e.target.checked)} /> Fresnel Effect</label>
              </Row>
            </div>
          </label>
        </div>
      </>)
    }),
  ]);
}
