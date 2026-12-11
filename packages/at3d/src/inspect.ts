/**
 * Optional `@use-gpu/at3d/inspect` subpath export.
 *
 * Kept separate from the main `@use-gpu/at3d` entry point so applications can
 * dynamically `import('@use-gpu/at3d/inspect')` on demand without paying any
 * bundle or parse cost when the inspector isn't opened.
 */

export * from './components/format-reversed-tsx';
