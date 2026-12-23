import type { StorageSource, UniformType } from '@use-gpu/core';

import { useMemo, useOne, useRef, useResource } from '@use-gpu/live';

import { seq } from '@use-gpu/math';
import { getUniformArraySize, getUniformArrayType } from '@use-gpu/core';

import { getScratchSource } from '../hooks/useScratchSource';
import { useDeviceContext } from '../providers/device-provider';

const READBACK_SOURCE = { flags: GPUBufferUsage?.COPY_DST | GPUBufferUsage?.MAP_READ, volatile: true };

export const useReadbackStorage = (
  source: StorageSource,
  buffers: number = 3,
) => {
  const device = useDeviceContext();
  const format = source.format as UniformType;

  const storages = useMemo(() =>
    seq(buffers).map(() => getScratchSource(device, format, READBACK_SOURCE)),
    [buffers, device, format]
  );

  let requested = -1;
  const mapped = useOne(() => seq(buffers).map(() => false));

  const cancelledRef = useRef<boolean>(false);
  useResource((dispose) => dispose(() => cancelledRef.current = true));

  const dispatchCopy = () => {
    const {current: cancelled} = cancelledRef;
    if (cancelled) return null;

    const i = requested = mapped.indexOf(false);
    if (i >= 0) {
      const [storage, allocate] = storages[i];
      const byteLength = getUniformArraySize(format, source.length);
      allocate(source.length);

      const commandEncoder = device.createCommandEncoder();
      commandEncoder.copyBufferToBuffer(source.buffer, 0, storage.buffer, 0, byteLength);
      return commandEncoder.finish();
    }
    else {
      return null;
    }
  };

  const asyncRead = async () => {
    const i = requested;
    if (i >= 0) {
      const [storage] = storages[i];
      const {buffer} = storage;

      mapped[i] = true;
      await buffer.mapAsync(GPUMapMode.READ);

      const {current: cancelled} = cancelledRef;
      if (cancelled) {
        buffer.unmap();
        mapped[i] = false;

        return null;
      }

      const ctor = getUniformArrayType(format);
      const array = new ctor(buffer.getMappedRange());
      const data = array.slice();

      buffer.unmap();
      mapped[i] = false;

      return data;
    }

    return null;
  };

  return {dispatchCopy, asyncRead};
};
