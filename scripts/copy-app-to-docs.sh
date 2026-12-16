#!/bin/sh
set -e

if [ -d "../use.gpu-site/public" ]; then
  rm -rf ../use.gpu-site/public/demo/
  mkdir -p ../use.gpu-site/public/demo/
  cp -r dist/* ../use.gpu-site/public/demo/
fi
