import type { LC } from '@use-gpu/live';
import React from '@use-gpu/live';

import {
  LinearRGB, Pass, FlatCamera, DebugAtlas, DebugProvider,
} from '@use-gpu/workbench';
import {
  UI, Layout, Absolute, Flex, Block, Inline, Text, Embed,
} from '@use-gpu/layout';
import { Cursor, PanControls } from '@use-gpu/interact';

import { GlyphControls } from '../../ui/glyph-controls';
import { InfoBox } from '../../ui/info-box';

export const DebugAtlasPage: LC = () => {

  const view = (
    <LinearRGB>
      <Cursor cursor="move" />
      <Pass>
        <UI>
          <Layout>
            <Absolute
              left={10}
              right={-300}
              top='70%'
              bottom={10}
              direction="x"
            >
              <Flex width="100%" gap={50}>
                <Block>
                  <Inline>
                    <Text
                      size={30}
                      text="Balanced Text Wrap"
                      weight="bold"
                      color={[0.35, 0.35, 0.35, 1]}
                    />
                  </Inline>
                  <Inline align='justify-start' balanced={true}>
                    <Text
                      size={55}
                      text="A simple"
                      weight="bold"
                      color={[0.5, 0.5, 0.5, 1]}
                    />
                    <Text
                      size={55}
                      family="Lato, Noto Emoji"
                      text={" and efficient method is ⭐️✨✌️🌿🐲🐬🍅🍲🫕🏴‍☠️👨‍🚀 presented which allows improved rendering of glyphs composed of curved and linear elements. A distance field is generated from a glyph image, and then stored into a channel of an RGBA texture.\n\nIn the simplest case, this texture can then be rendered simply by using the alpha-testing and alpha-thresholding feature of modern GPUs, without a custom shader. This allows the technique to be used on even the lowest-end 3D graphics hardware."}
                      color={[0.5, 0.5, 0.5, 1]}
                    />
                  </Inline>
                </Block>
                <Block>
                  <Inline>
                    <Text
                      size={30}
                      text="Greedy Text Wrap"
                      weight="bold"
                      color={[0.35, 0.35, 0.35, 1]}
                    />
                  </Inline>
                  <Inline align='justify-start' balanced={false}>
                    <Text
                      size={55}
                      text="A simple"
                      weight="bold"
                      color={[0.5, 0.5, 0.5, 1]}
                    />
                    <Text
                      size={55}
                      family="Lato, Noto Emoji"
                      text={" and efficient method is ⭐️✨✌️🌿🐲🐬🍅🍲🫕🏴‍☠️👨‍🚀 presented which allows improved rendering of glyphs composed of curved and linear elements. A distance field is generated from a glyph image, and then stored into a channel of an RGBA texture.\n\nIn the simplest case, this texture can then be rendered simply by using the alpha-testing and alpha-thresholding feature of modern GPUs, without a custom shader. This allows the technique to be used on even the lowest-end 3D graphics hardware."}
                      color={[0.5, 0.5, 0.5, 1]}
                    />
                  </Inline>
                </Block>
              </Flex>
            </Absolute>
            <Embed width={400} height={400}><DebugAtlas size={400} /></Embed>
          </Layout>
        </UI>
      </Pass>
    </LinearRGB>
  );

  const root = document.querySelector('#use-gpu .canvas');

  return (<>
    <InfoBox>Text rendering is accomplished using SDFs stored in an atlas</InfoBox>
    <GlyphControls
      container={root}
      hasContours
      render={({subpixel, contours}) =>
        <DebugProvider
          debug={{
            sdf2d: { subpixel, contours },
          }}
        >
          <PanControls
            key="atlas"
            active={true}
            render={(x, y, zoom) =>
              <FlatCamera x={x} y={y} zoom={zoom}>
                {view}
              </FlatCamera>
            }
          />
        </DebugProvider>
    } />
  </>)
};
