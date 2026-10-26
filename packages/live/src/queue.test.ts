import { describe, it, expect } from 'vitest';
import type { LiveFiber } from './types';
import { makeFiberQueue } from './queue';

describe("queue", () => {

  it("orders fibers in tree order", () => {
    const makeFiber = (props: any) => props as LiveFiber<any>;

    const f1 = makeFiber({ path: [0, 0, 0], depth: 3 });
    const f2 = makeFiber({ path: [0, 0, 0], depth: 4 });
    const f3 = makeFiber({ path: [0, 0, 1], depth: 3 });
    const f4 = makeFiber({ path: [0, 0, 1], depth: 4 });
    const f5 = makeFiber({ path: [0, 0, 1], depth: 5 });

    f1.id = 1;
    f2.id = 2;
    f3.id = 3;
    f4.id = 4;
    f5.id = 5;

    {
      const queue = makeFiberQueue();
      queue.insert(f1);
      queue.insert(f3);
      queue.insert(f2);
      queue.insert(f5);
      queue.insert(f4);

      expect(queue.all()).toEqual([f1, f2, f3, f4, f5]);
      expect(queue.pop()).toEqual(f1);
      expect(queue.pop()).toEqual(f2);
      expect(queue.pop()).toEqual(f3);
      expect(queue.pop()).toEqual(f4);
      expect(queue.pop()).toEqual(f5);
      expect(queue.pop()).toEqual(null);
    }

    {
      const queue = makeFiberQueue();
      queue.insert(f3);
      queue.insert(f5);
      queue.insert(f4);
      queue.insert(f2);
      queue.insert(f1);

      expect(queue.all()).toEqual([f1, f2, f3, f4, f5]);
      expect(queue.pop()).toEqual(f1);
      expect(queue.pop()).toEqual(f2);
      expect(queue.pop()).toEqual(f3);
      expect(queue.pop()).toEqual(f4);
      expect(queue.pop()).toEqual(f5);
      expect(queue.pop()).toEqual(null);
    }

    {
      const queue = makeFiberQueue();
      queue.insert(f3);
      queue.insert(f5);
      queue.insert(f4);

      queue.remove(f5);
      expect(queue.all()).toEqual([f3, f4]);

      queue.remove(f3);
      expect(queue.all()).toEqual([f4]);

      queue.remove(f4);
      expect(queue.all()).toEqual([]);

      queue.insert(f2);
      queue.insert(f1);
      expect(queue.all()).toEqual([f1, f2]);
      queue.remove(f2);
      expect(queue.all()).toEqual([f1]);
      queue.insert(f3);
      expect(queue.all()).toEqual([f1, f3]);
    }
  });

  it("re-orders fibers in tree order", () => {
    const makeFiber = (props: any) => props as LiveFiber<any>;

    const f1 = makeFiber({ path: [0, 0], depth: 2 });
    const f11 = makeFiber({ path: [0, 0, 1], depth: 3 });
    const f12 = makeFiber({ path: [0, 0, 3], depth: 3 });
    const f121 = makeFiber({ path: [0, 0, 3], depth: 4 });
    const f13 = makeFiber({ path: [0, 0, 4], depth: 3 });

    {
      const queue = makeFiberQueue();
      queue.insert(f1);
      queue.insert(f11);
      queue.insert(f12);
      queue.insert(f121);
      queue.insert(f13);

      expect(queue.all()).toEqual([f1, f11, f12, f121, f13]);

      f13.path[2] = 0;
      queue.reorder(f1);
      expect(queue.all()).toEqual([f1, f13, f11, f12, f121]);

      f13.path[2] = 2;
      queue.reorder(f1);
      expect(queue.all()).toEqual([f1, f11, f13, f12, f121]);
    }
  });

});
