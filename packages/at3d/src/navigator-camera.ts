import { mat4, vec3 } from "gl-matrix";
import type { Vec3 } from "./types";

/** Normalized native SpaceNavigator X right, Y toward the user, Z down, RX, RY, RZ. */
export type NavigatorAxes = readonly [number, number, number, number, number, number];

export type NavigatorCameraCommand = {
  readonly axes: NavigatorAxes;
  readonly speed?: number;
  /** Reframe once, then use the supplied axes as the new held state. */
  readonly reset?: boolean;
};

/** Directly usable as OrbitCamera props. Angles are in radians. */
export type NavigatorCameraPose = {
  readonly radius: number;
  readonly bearing: number;
  readonly pitch: number;
  readonly roll: number;
  readonly target: Vec3;
};

function response(axis: number): number {
  const deadzone = 0.06;
  if (!Number.isFinite(axis) || Math.abs(axis) <= deadzone) return 0;
  const u = (Math.min(1, Math.abs(axis)) - deadzone) / (1 - deadzone);
  return Math.sign(axis) * u * (0.4 + 0.6 * u);
}

/**
 * Six-axis model inspection. Feed changes to command(), then call advance() on
 * animation frames while moving, using one monotonic millisecond clock for both.
 * Assign pose to pick up from a mouse orbit. Neither input nor home is mutated.
 */
export class NavigatorCameraMotion {
  readonly home: NavigatorCameraPose;
  pose: NavigatorCameraPose;
  velocity: NavigatorAxes | null = null;
  timestamp = 0;
  // Keep the intermediate rotations in double precision, especially near poles.
  readonly basis: mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

  constructor(home: NavigatorCameraPose) {
    this.home = this.pose = home;
  }

  get moving(): boolean {
    return this.velocity !== null;
  }

  /** Returns whether to request a frame, including the final frame on release. */
  command({ axes, speed = 1, reset }: NavigatorCameraCommand, now: number): boolean {
    const wasMoving = this.moving;
    // Integrate the previous sample up to its replacement, including short taps
    // between frames. Repeated HID reports must not restart the frame clock.
    if (reset) this.pose = this.home;
    else if (wasMoving) this.advance(now);
    this.timestamp = now;

    const gain = Number.isFinite(speed) ? Math.min(4, Math.max(0.1, speed)) : 1;
    const [x, y, z, rx, ry, rz] = axes.map((axis) => response(axis) * gain);
    this.velocity = x || y || z || rx || ry || rz ? [x, y, z, rx, ry, rz] : null;
    return !!reset || wasMoving || this.moving;
  }

  advance(now: number): NavigatorCameraPose {
    if (!this.velocity || now <= this.timestamp) return this.pose;
    // Bound a single step after a suspended tab or a long GPU stall.
    const dt = Math.min(0.1, (now - this.timestamp) / 1000);
    this.timestamp = now;
    const [x, y, z, rx, ry, rz] = this.velocity;
    const { radius, target } = this.pose;
    let { bearing, pitch, roll } = this.pose;
    const nextRadius = Math.max(0.02, Math.min(500, radius * Math.exp(y * dt * 1.2)));

    // Camera-to-world is the inverse of makeOrbitMatrix's Z-X-Y view rotation.
    // Apply a single local axis-angle turn, so roll changes the other axes too.
    const m = this.basis;
    mat4.fromYRotation(m, -bearing);
    mat4.rotateX(m, m, -pitch);
    mat4.rotateZ(m, m, -roll);
    const axis: Vec3 = [rx, -rz, ry];
    const halfTurn = (Math.hypot(rx, ry, rz) * dt * Math.PI) / 4;
    if (halfTurn) mat4.rotate(m, m, halfTurn, axis);

    // Pan at the middle of the turn and dolly, in screen-relative units.
    const distance = Math.sqrt(radius * nextRadius) * dt * 0.65;
    const nextTarget: Vec3 = [x * distance, -z * distance, 0];
    vec3.transformMat4(nextTarget, nextTarget, m);
    vec3.add(nextTarget, nextTarget, target);

    if (halfTurn) {
      mat4.rotate(m, m, halfTurn, axis);
      const horizontal = Math.hypot(m[8], m[10]);
      pitch = Math.atan2(m[9], horizontal);
      // At a pole only the combined bearing/roll is identifiable.
      bearing = horizontal > 1e-8 ? Math.atan2(-m[8], m[10]) : Math.atan2(m[2], m[0]);
      roll = horizontal > 1e-8 ? Math.atan2(-m[1], m[5]) : 0;
    }
    return (this.pose = { radius: nextRadius, target: nextTarget, bearing, pitch, roll });
  }
}
