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
  width: '420px',
  padding: '20px',
  background: 'rgba(0, 0, 0, .75)',
};

type SSAOControlsProps = {
  container?: Element | null,
  render?: ({dolly, applyAO, showAO}: {
    dolly: number,
    applyAO: boolean,
    showAO: boolean,
  }) => LiveElement
};

export const SSAOControls: LC<SSAOControlsProps> = (props: SSAOControlsProps) => {
  const {container, render} = props;

  const [dolly, setDolly] = useState(1);
  const [showAO, setShowAO] = useState(false);
  const [applyAO, setApplyAO] = useState(true);

  return fragment([
    render ? render({dolly, applyAO, showAO}) : null,
    use(HTML, {
      container,
      style: STYLE,
      children: (<>
        <div>
          <label>
            <div style={{ paddingBottom: 20 }}>
              <Row>
                <div style={{ width: 100 }}>Dolly Zoom</div>
                <Slider min={0} max={1} value={dolly} step={0.01} onChange={setDolly} />
              </Row>
            </div>
          </label>
          <div>
            <label><input type="checkbox" checked={applyAO} onChange={(e) => setApplyAO(e.target.checked)} /> Apply Ambient Occlusion</label>
          </div>
          <div>
            <label><input type="checkbox" checked={showAO} onChange={(e) => setShowAO(e.target.checked)} /> Show Ambient Occlusion Samples</label>
          </div>

          <div style={{paddingTop: 20}}>Hold [ALT] to visualize occlusion rays for the selected pixel</div>
        </div>
      </>)
    }),
  ]);
}
