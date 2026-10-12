import type { LC } from '@use-gpu/live';

import React, { hot, into, useMemo, useOne, useResource, useState } from '@use-gpu/live';
import { FPSCounter } from '@use-gpu/webgpu';
import { DebugProvider, FontLoader } from '@use-gpu/workbench';
import { Router, Routes, useKeyboardState } from '@use-gpu/frame';

import { UseInspect } from '@use-gpu/inspect';
import { inspectGPU } from '@use-gpu/inspect-gpu';
import '@use-gpu/inspect/theme.css';

import { makeCanvasRoutes, makePageRoutes } from './routes';
import { makePagePicker } from './ui/page-picker';

import NOTO_SEQUENCES from './noto-emoji';

// @ts-ignore
const isDevelopment = process.env.NODE_ENV === 'development';

const base = isDevelopment ? '/' : '/demo/';

const getNotoEmojiURL = (name: string) => `${base}fonts/emoji/emoji_u${name}.png`;

// Toggle inspector with ctrl/cmd-I.
// Trigger re-render with ctrl/cmd-J.
const useInspector = () => {
  const [, setVersion] = useState<number>(0);
  const [inspect, setInspect] = useState<boolean>(true);

  useResource((dispose) => {
    const keydown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'i') setInspect((s) => !s);
      if ((e.ctrlKey || e.metaKey) && e.key === 'j') setVersion((s) => s + 1);
    }

    window.addEventListener('keydown', keydown);
    dispose(() => window.addEventListener('keydown', keydown));
  });

  return inspect;
};

export const FPSToggle = () => {
  const [fps, setFPS] = useState(false);
  const keyboard = useKeyboardState();
  useOne(() => keyboard.f && setFPS(!fps), keyboard.f);
  return fps ? <FPSCounter container="#use-gpu > .canvas" top={32} /> : null;
};

export const App: LC = hot(() => {

  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  const root = document.querySelector('#use-gpu')!;
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  const inner = document.querySelector('#use-gpu .canvas')!;

  const fonts = useOne(() => [
    {
      family: 'Lato',
      weight: 400,
      style: 'normal',
      src: base + 'fonts/Lato-Regular.ttf',
    },
    {
      family: 'Lato',
      weight: 400,
      style: 'italic',
      src: base + 'fonts/Lato-Italic.ttf',
    },
    {
      family: 'Lato',
      weight: 500,
      style: 'normal',
      src: base + 'fonts/Lato-Bold.ttf',
    },
    {
      family: 'Noto Emoji',
      weight: 400,
      style: 'normal',
      lazy: {
        sequences: NOTO_SEQUENCES,
        fetch: (index: number) => {
          // name = "XXXX_XXXX_XXXX" where X = codepoint in hex
          const seq = NOTO_SEQUENCES[index];
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
          const codepoints = [...seq].map(s => s.codePointAt(0)!);
          const name = codepoints.map(i => i.toString(16)).join('_');
          return getNotoEmojiURL(name);
        },
      },
    }
  ]);

  // Swap between pages
  const pageRouter = useMemo(() => (<>
    <Router base={base}>
      <Routes routes={makePageRoutes()} morph />
      <Routes routes={makePagePicker(root)} />
    </Router>
    <FPSToggle />
  </>), [base, root]);

  // Swap between WebGPU and 2D canvas
  const canvasRouter = useMemo(() => (
    <Router base={base}>
      <Routes routes={makeCanvasRoutes(pageRouter)} morph />
    </Router>
  ), [base, pageRouter]);

  const inspect = useInspector();

  const view = useMemo(() => (
    <FontLoader fonts={fonts}>
      {canvasRouter}
    </FontLoader>
  ), [canvasRouter, inner]);

  return (
    <UseInspect
      container={root}
      active={inspect}
      provider={DebugProvider}
      extensions={[inspectGPU]}
    >
      {view}
    </UseInspect>
  )
  // @ts-ignore
}, module);

App.displayName = 'App';
