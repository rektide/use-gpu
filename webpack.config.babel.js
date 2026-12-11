import path from 'path';
import fs from 'fs';
import url from 'url';
import WasmPackPlugin from '@wasm-tool/wasm-pack-plugin';
import DotenvPlugin from 'webpack-dotenv-plugin';
import TerserPlugin from 'terser-webpack-plugin';

const isDevelopment = process.env.NODE_ENV === 'development';

import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = url.fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const extraAssetDir = process.env.AT3D_ASSET_DIR
  ? path.resolve(process.env.AT3D_ASSET_DIR)
  : null;

export default {
  mode: isDevelopment ? 'development' : 'production',
  entry: {
    // Hot reload client
    use: isDevelopment ? [
      './packages/app/src/index.tsx',
      'webpack-dev-server/client/index.js?hot=true&live-reload=true'
    ] : ['./packages/app/src/index.tsx'],
  },
  output: {
    path: path.resolve(__dirname, 'dist'),
    publicPath: isDevelopment ? '/dist/' : '/demo/dist/',
    filename: '[name].bundle.js',
  },
  resolve: {
    modules: ['node_modules'],
    extensions: ['.ts', '.tsx', '.js', '.json']
  },
  plugins: [
    new WasmPackPlugin({
      crateDirectory: path.resolve(__dirname, 'rust/use-gpu-text'),
      outDir: path.resolve(__dirname, 'packages/glyph/pkg'),
      outName: "use_gpu_text",
      forceMode: "production"
    }),
    new DotenvPlugin({
      path: '.env.local',
      sample: '.env.local.example',
      allowEmptyValues: true,
    }),
  ],
  experiments: {
    syncWebAssembly: true,
  },
  optimization: {
    minimize: true,
    minimizer: [
      new TerserPlugin({
        terserOptions: {
          // Ensure components remain readable in inspector
          keep_fnames: true,
        },
      }),
    ],
  },
  module: {
    rules: [
      {
        test: /\.(ts|js)x?$/,
        exclude: [/node_modules/],
        loader: 'babel-loader',
      },
      {
        test: /\.wgsl$/i,
        exclude: [/node_modules/, /packages\/wgsl/],
        use: [{
          loader: path.resolve(__dirname, 'packages/wgsl-loader/src/webpack.ts'),
          options: {minify: !isDevelopment},
        }],
      },
      {
        test: /\.css$/i,
        use: ["style-loader", "css-loader"],
      },
    ],
  },
  devtool: isDevelopment ? 'eval-source-map' : false,
  devServer: {
    publicPath: '/dist/',
    contentBase: extraAssetDir
      ? [path.join(__dirname, 'public'), extraAssetDir]
      : path.join(__dirname, 'public'),
    compress: true,
    port: 8777,
    historyApiFallback: true,
    hot: true,
  }
};
