import { describe, expect, it } from "vitest";
import { eulerRadToLightDirection } from "../components/light-utils";
import {
  convertUseGpuLights,
  lightDirectionToEulerRad,
  rgbToHex,
  USEGPU_LIGHT_KIND,
} from "./lights";

describe("capture/lights", () => {
  it("converts RGB floats to hex", () => {
    expect(rgbToHex([1, 0.5, 0, 1])).toBe("#ff8000");
    expect(rgbToHex([0, 0, 0, 1])).toBe("#000000");
    expect(rgbToHex(null)).toBe("#ffffff");
  });

  it("round-trips direction vectors through lightDirectionToEulerRad <-> eulerRadToLightDirection", () => {
    const dirs: [number, number, number][] = [
      [0, 0, -1],
      [0, -1, 0],
      [1, 0, 0],
      [-0.5, -0.7, -0.5],
      [0.3, 0.6, 0.74],
    ];

    for (const raw of dirs) {
      const len = Math.hypot(raw[0], raw[1], raw[2]);
      const expected = [raw[0] / len, raw[1] / len, raw[2] / len];
      const euler = lightDirectionToEulerRad(raw);
      const actual = eulerRadToLightDirection(euler);

      expect(actual[0]).toBeCloseTo(expected[0], 5);
      expect(actual[1]).toBeCloseTo(expected[1], 5);
      expect(actual[2]).toBeCloseTo(expected[2], 5);
    }
  });

  it("converts ambient, dome, point, directional, and spot Use.GPU lights", () => {
    const converted = convertUseGpuLights([
      { kind: USEGPU_LIGHT_KIND.AMBIENT, color: [0.5, 0.5, 1, 1], intensity: 0.3 },
      { kind: USEGPU_LIGHT_KIND.DOME, color: [1, 1, 1, 1], intensity: 0.8 },
      {
        kind: USEGPU_LIGHT_KIND.POINT,
        position: [1, 2, 3, 1],
        color: [1, 0, 0, 1],
        intensity: 15,
        shadow: { fov: 0 },
      },
      {
        kind: USEGPU_LIGHT_KIND.DIRECTIONAL,
        position: [0, 10, 0, 0],
        color: [1, 1, 0.9, 1],
        intensity: 2,
      },
      {
        kind: USEGPU_LIGHT_KIND.SPOT,
        position: [0, 5, 2, 1],
        normal: [0, -1, 0, 0],
        color: [0.2, 0.8, 1, 1],
        intensity: 20,
        opts: [Math.cos(Math.PI / 6), 0, 0, 0],
      },
    ]);

    expect(converted.map((l) => l.lightType)).toEqual([
      "ambient",
      "hemisphere",
      "point",
      "directional",
      "spot",
    ]);
    expect(converted[0]).toMatchObject({ color: "#8080ff", intensity: 0.3 });
    expect(converted[2]).toMatchObject({
      transform: { position: [1, 2, 3] },
      castShadow: true,
    });
    expect(converted[4].angle).toBeCloseTo(Math.PI / 6, 5);
  });
});
