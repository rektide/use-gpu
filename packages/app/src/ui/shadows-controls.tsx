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

type ShadowsControlsProps = {
  container?: Element | null,
  children?: ({light}: {
    light: number,
    showTexels: boolean,
  }) => LiveElement
};

export const ShadowsControls: LC<ShadowsControlsProps> = (props: ShadowsControlsProps) => {
  const {container, children} = props;

  const [light, setLight] = useState(1);
  const [showTexels, setShowTexels] = useState(true);

  return fragment([
    children ? children({light, showTexels}) : null,
    use(HTML, {
      container,
      style: STYLE,
      children: (<>
        <div>
          <label>
            <div>
              <Row>
                <label><input type="checkbox" checked={showTexels} onChange={(e) => setShowTexels(e.target.checked)} /> Show Depth Texels</label>
              </Row>
              <div>&nbsp;</div>
              <Row>
                <div style={{ width: 100 }}>Light</div>
                <select style={{marginLeft: 20}} value={light} onChange={(e) => setLight(+e.target.value)}>
                  <option value="0">Directional</option>
                  <option value="1">Point</option>
                  <option value="2">Spot Wide</option>
                  <option value="3">Spot Narrow</option>
                </select>
              </Row>
            </div>
          </label>
        </div>
      </>)
    }),
  ]);
}
