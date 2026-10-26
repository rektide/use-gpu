import { describe, it, expect } from 'vitest';
import { TEXTURE_STORAGE_TYPES, getTextureStorageType, getTextureFormatSize } from './constants';
import { getUniformSize } from './uniform';

describe('texture formats', () => {
  it('texture formats match equivalent uniform formats', () => {
    for (const k in TEXTURE_STORAGE_TYPES) {
      const t = getTextureStorageType(k);

      const s1 = getTextureFormatSize(k);
      const s2 = getUniformSize(t);

      expect(s1).toEqual(s2);
    }
  });
});
