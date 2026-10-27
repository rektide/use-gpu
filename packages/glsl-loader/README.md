# @use-gpu/glsl-loader

GLSL (webpack / rollup / esbuild) loader for `@use-gpu/shader`

```sh
npm install --save @use-gpu/glsl-loader
```

```sh
yarn add @use-gpu/glsl-loader
```

**Docs**: https://usegpu.live/docs/reference-loader-@use-gpu-glsl-loader

## Usage

#### Webpack Config

For webpack, it will emit ESM or CommonJS automatically:

```js
{
  // ...
  module: {
    rules: [
      //...
      {
        test: /\.glsl$/i,
        use: ['@use-gpu/glsl-loader'],
      },
    ],
  },
}
```

#### Rollup.js (alpha/experimental)

For rollup, import the plugin as:

```js
import rollupGLSL from "@use-gpu/glsl-loader/rollup";
```

#### Esbuild

For esbuild, import the plugin as:

```js
import glslPlugin from "@use-gpu/glsl-loader/esbuild";
```

#### Import

You can then do:

```js
import shader from './shader.glsl';
```

This will import a `ParsedBundle` that can be used with `@use-gpu/shader`'s `linkBundle(...)` function.

If you use a named import:
```js
import { symbol } from './shader.glsl';
```

You will get the same `ParsedBundle`, but with `entry` set to the imported symbol name.

## Typescript

To allow shader imports to type check, use the `shader2ts` script from `@use-gpu/shader` to emit .d.ts files, e.g. for `src/`:

```
npx @use-gpu/shader --lang wgsl --noEmit --typeDef src
```

## Colofon

Made by [Steven Wittens](https://acko.net). Part of `@use-gpu`.

