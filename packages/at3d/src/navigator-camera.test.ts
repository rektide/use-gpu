import { describe, expect, it } from "vitest";
import { makeOrbitMatrix } from "../../core/src/view";
import {
  NavigatorCameraMotion,
  type NavigatorAxes,
  type NavigatorCameraPose,
} from "./navigator-camera";

const home: NavigatorCameraPose = { radius: 4, bearing: 0, pitch: 0, roll: 0, target: [0, 0, 0] };
const zero: NavigatorAxes = [0, 0, 0, 0, 0, 0];

function hold(axes: NavigatorAxes, speed = 1, frameMs = 20, duration = 1000) {
  const camera = new NavigatorCameraMotion(home);
  camera.command({ axes, speed }, 0);
  for (let t = frameMs; t <= duration; t += frameMs) camera.advance(t);
  return camera;
}

function view({ radius, bearing, pitch, roll, target }: NavigatorCameraPose) {
  return makeOrbitMatrix(radius, bearing, pitch, roll, target);
}

describe("NavigatorCameraMotion", () => {
  it("maps native right, toward and down onto pan, dolly and vertical pan", () => {
    const { pose } = hold([1, 1, 1, 0, 0, 0]);
    expect(pose.target[0]).toBeGreaterThan(0);
    expect(pose.target[1]).toBeCloseTo(-pose.target[0]);
    expect(pose.target[2]).toBe(0);
    expect(pose.radius).toBeGreaterThan(home.radius);
    expect(hold([0, -1, 0, 0, 0, 0]).pose.radius).toBeLessThan(home.radius);
  });

  it("orbits about the pivot, rolls about the view axis, and pans in the rolled frame", () => {
    expect(hold([0, 0, 0, 1, 0, 0]).pose.pitch).toBeCloseTo(-Math.PI / 2);
    expect(hold([0, 0, 0, 0, 0, 1]).pose.bearing).toBeCloseTo(Math.PI / 2);
    const camera = hold([0, 0, 0, 0, 1, 0]);
    expect(camera.pose.roll).toBeCloseTo(-Math.PI / 2);
    expect(camera.pose.target).toEqual(home.target);
    camera.command({ axes: [1, 0, 0, 0, 0, 0] }, 1000);
    const { target } = camera.advance(1050);
    expect(target[0]).toBeCloseTo(0);
    expect(target[1]).toBeGreaterThan(0);
  });

  it("can cross both poles and return to the same Use.GPU view", () => {
    const camera = hold([0, 0, 0, 1, 0, 0], 1, 10, 4000);
    const expected = view(home);
    view(camera.pose).forEach((value, i) => expect(value).toBeCloseTo(expected[i], 6));
  });

  it("integrates held rates independently of input and render frequency", () => {
    const axes: NavigatorAxes = [0.3, -0.4, 0.55, 0.9, 0.5, -0.7];
    const expected = view(hold(axes, 1, 10).pose);
    const camera = new NavigatorCameraMotion(home);
    for (let t = 0; t < 1000; t += 5) camera.command({ axes }, t);
    view(camera.advance(1000)).forEach((value, i) => expect(value).toBeCloseTo(expected[i], 4));
    view(hold(axes, 2, 10, 500).pose).forEach((value, i) =>
      expect(value).toBeCloseTo(expected[i], 4),
    );
  });

  it("ignores jitter, preserves short taps, stops immediately and resets to home", () => {
    const camera = new NavigatorCameraMotion(home);
    expect(camera.command({ axes: [0.05, -0.02, 0, 0, NaN, 0] }, 0)).toBe(false);
    expect(camera.advance(700)).toBe(home);
    camera.command({ axes: [1, 0, 0, 0, 0, 0] }, 750);
    expect(camera.command({ axes: zero }, 755)).toBe(true);
    const stopped = camera.pose;
    expect(stopped.target[0]).toBeGreaterThan(0);
    expect(camera.moving).toBe(false);
    expect(camera.advance(3000)).toBe(stopped);
    expect(camera.command({ axes: zero, reset: true }, 4000)).toBe(true);
    expect(camera.pose).toBe(home);
    expect(home.target).toEqual([0, 0, 0]);
  });

  it("bounds large samples, speed, and elapsed time following a stall", () => {
    const camera = new NavigatorCameraMotion(home);
    camera.command({ axes: [4, 0, 0, 0, 0, 0], speed: 100 }, 0);
    expect(camera.advance(10000).target[0]).toBeCloseTo(
      hold([1, 0, 0, 0, 0, 0], 4, 10, 100).pose.target[0],
    );
    expect(hold([1, 0, 0, 0, 0, 0], -1).pose).toEqual(hold([1, 0, 0, 0, 0, 0], 0.1).pose);
  });
});
